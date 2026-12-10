import { and, desc, eq, gte, ilike, lt, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  certificateAuditLogs,
  certificates,
  users,
} from "../db/schema.js";

type AuditLogFilters = {
  page: number;
  pageSize: number;
  search?: string;
};

interface PageRequest {
  page: number;
  pageSize: number;
}

function getPagination(page: number, pageSize: number, total: number) {
  const totalPages = Math.ceil(total / pageSize);
  return {
    page: Math.min(page, Math.max(totalPages, 1)),
    pageSize,
    total,
    totalPages,
  };
}

function getDailySeries(
  rows: { bucket: string; count: number }[],
  start: Date,
) {
  const countsByDate = new Map(rows.map((row) => [row.bucket, row.count]));
  return Array.from({ length: 30 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + index);
    const bucket = date.toISOString().slice(0, 10);
    return { date: bucket, count: countsByDate.get(bucket) ?? 0 };
  });
}

function sumPeriod(
  rows: { bucket: string; count: number }[],
  start: Date,
  end: Date,
) {
  const startDate = start.toISOString().slice(0, 10);
  const endDate = end.toISOString().slice(0, 10);
  return rows.reduce(
    (total, row) =>
      row.bucket >= startDate && row.bucket < endDate
        ? total + row.count
        : total,
    0,
  );
}

export async function getAdminOverview() {
  const today = new Date();
  const currentStart = new Date(Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate() - 29,
  ));
  const currentEnd = new Date(Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate() + 1,
  ));
  const previousStart = new Date(currentStart);
  previousStart.setUTCDate(previousStart.getUTCDate() - 30);
  const [userCounts, certificateCounts, recentActivity, certificateDaily, accountDaily] =
    await Promise.all([
    db
      .select({
        role: users.role,
        active: users.isActive,
        count: sql<number>`count(*)::int`,
      })
      .from(users)
      .groupBy(users.role, users.isActive),
    db
      .select({
        status: certificates.status,
        count: sql<number>`count(*)::int`,
      })
      .from(certificates)
      .groupBy(certificates.status),
    getAdminAuditLogs({ page: 1, pageSize: 6 }),
    db
      .select({
        bucket: sql<string>`to_char(date_trunc('day', ${certificates.issuedAt}), 'YYYY-MM-DD')`,
        count: sql<number>`count(*)::int`,
      })
      .from(certificates)
      .where(
        and(
          eq(certificates.status, "issued"),
          gte(certificates.issuedAt, previousStart),
          lt(certificates.issuedAt, currentEnd),
        ),
      )
      .groupBy(sql`date_trunc('day', ${certificates.issuedAt})`)
      .orderBy(sql`date_trunc('day', ${certificates.issuedAt})`),
    db
      .select({
        bucket: sql<string>`to_char(date_trunc('day', ${users.createdAt}), 'YYYY-MM-DD')`,
        count: sql<number>`count(*)::int`,
      })
      .from(users)
      .where(
        and(
          gte(users.createdAt, previousStart),
          lt(users.createdAt, currentEnd),
        ),
      )
      .groupBy(sql`date_trunc('day', ${users.createdAt})`)
      .orderBy(sql`date_trunc('day', ${users.createdAt})`),
  ]);

  const certificateTrend = getDailySeries(certificateDaily, currentStart);
  const accountTrend = getDailySeries(accountDaily, currentStart);
  const usersByRole = new Map(
    userCounts.map((row) => [`${row.role}:${row.active}`, row.count]),
  );
  const certificatesByStatus = new Map(
    certificateCounts.map((row) => [row.status, row.count]),
  );

  return {
    stats: {
      issuerAccounts: userCounts
        .filter((row) => row.role === "issuer")
        .reduce((total, row) => total + row.count, 0),
      verifierAccounts: userCounts
        .filter((row) => row.role === "verifier")
        .reduce((total, row) => total + row.count, 0),
      issuedCertificates: certificatesByStatus.get("issued") ?? 0,
      activeAccounts: userCounts
        .filter((row) => row.active)
        .reduce((total, row) => total + row.count, 0),
      pendingAccountReviews:
        (usersByRole.get("issuer:false") ?? 0) +
        (usersByRole.get("verifier:false") ?? 0),
    },
    trends: {
      certificates: certificateTrend,
      accounts: accountTrend,
    },
    comparison: {
      certificates: {
        current: sumPeriod(certificateDaily, currentStart, currentEnd),
        previous: sumPeriod(certificateDaily, previousStart, currentStart),
      },
      accounts: {
        current: sumPeriod(accountDaily, currentStart, currentEnd),
        previous: sumPeriod(accountDaily, previousStart, currentStart),
      },
    },
    recentActivity: recentActivity.logs,
  };
}

export async function getAdminSecuritySnapshot({
  page,
  pageSize,
}: PageRequest) {
  const [registrationCounts, revokedResult, inactiveAccountsResult, totalResult] =
    await Promise.all([
      db
        .select({
          status: certificates.registrationStatus,
          count: sql<number>`count(*)::int`,
        })
        .from(certificates)
        .groupBy(certificates.registrationStatus),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(certificates)
        .where(eq(certificates.status, "revoked")),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(eq(users.isActive, false)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(certificates)
        .where(eq(certificates.registrationStatus, "failed")),
    ]);

  const total = totalResult[0]?.count ?? 0;
  const pagination = getPagination(page, pageSize, total);
  const records = await db
    .select({
      id: certificates.id,
      certificateId: certificates.certificateId,
      issuerName: users.institutionName,
      status: certificates.status,
      registrationStatus: certificates.registrationStatus,
      updatedAt: certificates.updatedAt,
    })
    .from(certificates)
    .leftJoin(users, eq(certificates.issuerId, users.id))
    .where(eq(certificates.registrationStatus, "failed"))
    .orderBy(desc(certificates.updatedAt))
    .limit(pageSize)
    .offset((pagination.page - 1) * pageSize);

  const registrationsByStatus = new Map(
    registrationCounts.map((row) => [row.status, row.count]),
  );

  return {
    stats: {
      failedRegistrations: registrationsByStatus.get("failed") ?? 0,
      pendingRegistrations: registrationsByStatus.get("submitted") ?? 0,
      revokedCertificates: revokedResult[0]?.count ?? 0,
      inactiveAccounts: inactiveAccountsResult[0]?.count ?? 0,
    },
    failedRegistrations: records.map((record) => ({
      ...record,
      issuerName: record.issuerName ?? "Unknown issuer",
    })),
    pagination,
  };
}

export async function getAdminBlockchainSnapshot({
  page,
  pageSize,
}: PageRequest) {
  const [registrationCounts, totalResult] = await Promise.all([
    db
      .select({
        status: certificates.registrationStatus,
        count: sql<number>`count(*)::int`,
      })
      .from(certificates)
      .groupBy(certificates.registrationStatus),
    db.select({ count: sql<number>`count(*)::int` }).from(certificates),
  ]);
  const total = totalResult[0]?.count ?? 0;
  const pagination = getPagination(page, pageSize, total);
  const recentRegistrations = await db
    .select({
      id: certificates.id,
      certificateId: certificates.certificateId,
      blockchainTxHash: certificates.blockchainTxHash,
      blockchainBlockNumber: certificates.blockchainBlockNumber,
      registrationStatus: certificates.registrationStatus,
      updatedAt: certificates.updatedAt,
    })
    .from(certificates)
    .orderBy(desc(certificates.updatedAt))
    .limit(pageSize)
    .offset((pagination.page - 1) * pageSize);

  const registrationsByStatus = new Map(
    registrationCounts.map((row) => [row.status, row.count]),
  );

  return {
    stats: {
      confirmed: registrationsByStatus.get("confirmed") ?? 0,
      pending: registrationsByStatus.get("submitted") ?? 0,
      failed: registrationsByStatus.get("failed") ?? 0,
      notSubmitted: registrationsByStatus.get("not_submitted") ?? 0,
    },
    recentRegistrations,
    pagination,
  };
}

export async function getAdminAuditLogs({
  page,
  pageSize,
  search,
}: AuditLogFilters) {
  const searchFilter = search
    ? or(
        ilike(certificateAuditLogs.action, `%${search}%`),
        ilike(users.firstName, `%${search}%`),
        ilike(users.lastName, `%${search}%`),
        ilike(users.email, `%${search}%`),
        ilike(certificates.certificateId, `%${search}%`),
      )
    : undefined;

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(certificateAuditLogs)
    .leftJoin(users, eq(certificateAuditLogs.actorId, users.id))
    .leftJoin(
      certificates,
      eq(certificateAuditLogs.certificateRowId, certificates.id),
    )
    .where(searchFilter ? and(searchFilter) : undefined);
  const total = countResult?.count ?? 0;
  const pagination = getPagination(page, pageSize, total);
  const logs = await db
    .select({
      id: certificateAuditLogs.id,
      action: certificateAuditLogs.action,
      target: certificates.certificateId,
      actor: sql<string>`coalesce(nullif(trim(${users.firstName} || ' ' || ${users.lastName}), ''), 'System')`,
      actorEmail: users.email,
      createdAt: certificateAuditLogs.createdAt,
      metadata: certificateAuditLogs.metadata,
    })
    .from(certificateAuditLogs)
    .leftJoin(users, eq(certificateAuditLogs.actorId, users.id))
    .leftJoin(
      certificates,
      eq(certificateAuditLogs.certificateRowId, certificates.id),
    )
    .where(searchFilter ? and(searchFilter) : undefined)
    .orderBy(desc(certificateAuditLogs.createdAt))
    .limit(pageSize)
    .offset((pagination.page - 1) * pageSize);

  return { logs, pagination };
}
