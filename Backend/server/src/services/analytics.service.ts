import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  certificates,
  credentialClaims,
  users,
} from "../db/schema.js";
import { CertificateServiceError } from "./certificate.service.js";

async function getAuthorizedIssuer(clerkUserId: string) {
  const [issuer] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.clerkId, clerkUserId))
    .limit(1);
  if (!issuer) throw new CertificateServiceError("An active issuer account is required.", 403);
  return issuer;
}

function windowBounds(days: number): { from: Date; to: Date; buckets: number; unit: "day" | "week" | "month" } {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  const unit = days <= 30 ? "day" : days <= 90 ? "week" : "month";
  const buckets = days <= 30 ? days : days <= 90 ? Math.ceil(days / 7) : 12;
  return { from, to, buckets, unit };
}

function parseDays(raw: unknown): number {
  const n = Number(raw);
  if ([7, 30, 90, 365].includes(n)) return n;
  return 30;
}

/** Fill missing time buckets with zero so charts never have gaps. */
function fillBuckets(
  rows: { bucket: string; value: number }[],
  from: Date,
  unit: "day" | "week" | "month",
  buckets: number,
): { bucket: string; value: number }[] {
  const map = new Map(rows.map((r) => [r.bucket, r.value]));
  const result: { bucket: string; value: number }[] = [];
  const cursor = new Date(from);
  for (let i = 0; i < buckets; i += 1) {
    let label: string;
    if (unit === "day") {
      label = cursor.toISOString().slice(0, 10);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    } else if (unit === "week") {
      label = cursor.toISOString().slice(0, 10);
      cursor.setUTCDate(cursor.getUTCDate() + 7);
    } else {
      label = cursor.toISOString().slice(0, 7);
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    result.push({ bucket: label, value: map.get(label) ?? 0 });
  }
  return result;
}

export async function getIssuerAnalytics(clerkUserId: string, rawDays: unknown) {
  const issuer = await getAuthorizedIssuer(clerkUserId);
  const days = parseDays(rawDays);
  const { from, to, unit, buckets } = windowBounds(days);

  const truncExpr =
    unit === "month"
      ? sql<string>`to_char(date_trunc('month', ${certificates.issuedAt}), 'YYYY-MM')`
      : sql<string>`to_char(date_trunc('${sql.raw(unit)}', ${certificates.issuedAt}), 'YYYY-MM-DD')`;

  const claimTruncExpr =
    unit === "month"
      ? sql<string>`to_char(date_trunc('month', ${credentialClaims.createdAt}), 'YYYY-MM')`
      : sql<string>`to_char(date_trunc('${sql.raw(unit)}', ${credentialClaims.createdAt}), 'YYYY-MM-DD')`;

  const baseWhere = and(
    eq(certificates.issuerId, issuer.id),
    gte(certificates.issuedAt, from),
    lt(certificates.issuedAt, to),
  );

  // 1. Issuance trend
  const issuanceTrendRaw = await db
    .select({
      bucket: truncExpr,
      value: sql<number>`count(*)::int`,
    })
    .from(certificates)
    .where(baseWhere)
    .groupBy(truncExpr)
    .orderBy(truncExpr);

  // 2. Revocation trend
  const revocationTrendRaw = await db
    .select({
      bucket: truncExpr,
      value: sql<number>`count(*)::int`,
    })
    .from(certificates)
    .where(
      and(
        eq(certificates.issuerId, issuer.id),
        eq(certificates.status, "revoked"),
        gte(certificates.issuedAt, from),
        lt(certificates.issuedAt, to),
      ),
    )
    .groupBy(truncExpr)
    .orderBy(truncExpr);

  // 3. Certificate type breakdown (all-time for this issuer)
  const typeBreakdown = await db
    .select({
      type: certificates.certificateType,
      count: sql<number>`count(*)::int`,
    })
    .from(certificates)
    .where(eq(certificates.issuerId, issuer.id))
    .groupBy(certificates.certificateType)
    .orderBy(sql`count(*) desc`);

  // 4. Status breakdown (current snapshot)
  const statusBreakdown = await db
    .select({
      status: certificates.status,
      count: sql<number>`count(*)::int`,
    })
    .from(certificates)
    .where(eq(certificates.issuerId, issuer.id))
    .groupBy(certificates.status)
    .orderBy(sql`count(*) desc`);

  // 5. Claim activity trend
  const claimTrendRaw = await db
    .select({
      bucket: claimTruncExpr,
      status: credentialClaims.status,
      value: sql<number>`count(*)::int`,
    })
    .from(credentialClaims)
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .where(
      and(
        eq(certificates.issuerId, issuer.id),
        gte(credentialClaims.createdAt, from),
        lt(credentialClaims.createdAt, to),
      ),
    )
    .groupBy(claimTruncExpr, credentialClaims.status)
    .orderBy(claimTruncExpr);

  // 6. Blockchain registration stats (all-time)
  const blockchainStats = await db
    .select({
      registrationStatus: certificates.registrationStatus,
      count: sql<number>`count(*)::int`,
    })
    .from(certificates)
    .where(eq(certificates.issuerId, issuer.id))
    .groupBy(certificates.registrationStatus);

  // --- shape results ---

  const issuanceTrend = fillBuckets(
    issuanceTrendRaw.map((r) => ({ bucket: r.bucket, value: r.value })),
    from, unit, buckets,
  );

  const revocationTrend = fillBuckets(
    revocationTrendRaw.map((r) => ({ bucket: r.bucket, value: r.value })),
    from, unit, buckets,
  );

  // Merge claim trend into per-bucket {claimed, requested, rejected}
  const claimMap = new Map<string, { claimed: number; requested: number; rejected: number }>();
  for (const row of claimTrendRaw) {
    const entry = claimMap.get(row.bucket) ?? { claimed: 0, requested: 0, rejected: 0 };
    if (row.status === "claimed") entry.claimed += row.value;
    else if (row.status === "requested") entry.requested += row.value;
    else if (row.status === "rejected") entry.rejected += row.value;
    claimMap.set(row.bucket, entry);
  }
  const claimTrend = fillBuckets(
    [...claimMap.entries()].map(([bucket, v]) => ({ bucket, value: v.claimed + v.requested + v.rejected })),
    from, unit, buckets,
  ).map((b) => {
    const detail = claimMap.get(b.bucket) ?? { claimed: 0, requested: 0, rejected: 0 };
    return { bucket: b.bucket, ...detail };
  });

  const blockchainMap: Record<string, number> = {};
  for (const row of blockchainStats) {
    blockchainMap[row.registrationStatus] = row.count;
  }

  return {
    window: { days, unit, from: from.toISOString(), to: to.toISOString() },
    issuanceTrend,
    revocationTrend,
    claimTrend,
    typeBreakdown,
    statusBreakdown,
    blockchain: {
      confirmed: blockchainMap["confirmed"] ?? 0,
      submitted: blockchainMap["submitted"] ?? 0,
      failed: blockchainMap["failed"] ?? 0,
      notSubmitted: blockchainMap["not_submitted"] ?? 0,
    },
  };
}
