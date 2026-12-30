import assert from "node:assert/strict";
import test from "node:test";
import {
  countBulkInvitationStates,
  decideClaimInvitationQueue,
  resolveClaimInvitationState,
} from "./credential-lifecycle.service.js";

const now = new Date("2026-12-22T12:00:00.000Z");

function delivery(
  status: "queued" | "sending" | "sent" | "retry" | "failed",
  id = 1,
  attempts = 1,
) {
  return {
    id,
    status,
    attempts,
    createdAt: new Date("2026-12-22T10:00:00.000Z"),
    updatedAt: new Date("2026-12-22T10:30:00.000Z"),
    nextAttemptAt: new Date("2026-12-22T10:00:00.000Z"),
  };
}

function token(
  expiresAt: string,
  options: { revokedAt?: Date | null; usedAt?: Date | null } = {},
) {
  return {
    id: 1,
    createdAt: new Date("2026-12-22T10:00:00.000Z"),
    expiresAt: new Date(expiresAt),
    revokedAt: options.revokedAt ?? null,
    usedAt: options.usedAt ?? null,
  };
}

function resolve(input: {
  claimStatus?: string | null;
  deliveries?: ReturnType<typeof delivery>[];
  tokens?: ReturnType<typeof token>[];
}) {
  return resolveClaimInvitationState({
    claimStatus: input.claimStatus ?? null,
    deliveries: input.deliveries ?? [],
    tokens: input.tokens ?? [],
    auditEvents: [],
    now,
  });
}

test("resolves invitation states and gives claimed status precedence", () => {
  assert.equal(resolve({}).status, "not_invited");
  assert.equal(resolve({ deliveries: [delivery("queued")] }).status, "pending");
  assert.equal(resolve({ deliveries: [delivery("sending")] }).status, "pending");
  assert.equal(resolve({ deliveries: [delivery("retry")] }).status, "pending");
  assert.equal(
    resolve({
      deliveries: [delivery("sent")],
      tokens: [token("2026-12-25T10:00:00.000Z")],
    }).status,
    "invitation_sent",
  );
  assert.equal(
    resolve({
      deliveries: [delivery("sent")],
      tokens: [token("2026-12-21T10:00:00.000Z")],
    }).status,
    "expired",
  );
  assert.equal(
    resolve({
      deliveries: [delivery("sent")],
      tokens: [token("2026-12-25T10:00:00.000Z", { revokedAt: now })],
    }).status,
    "revoked",
  );
  assert.equal(resolve({ deliveries: [delivery("failed")] }).status, "failed");
  assert.equal(
    resolve({
      claimStatus: "claimed",
      deliveries: [delivery("queued")],
    }).status,
    "claimed",
  );
});

test("resend counts count new deliveries, not worker attempts", () => {
  assert.equal(
    resolve({
      deliveries: [delivery("retry", 1, 5)],
    }).resendCount,
    0,
  );
  assert.equal(
    resolve({
      deliveries: [delivery("sent", 2), delivery("failed", 1, 5)],
    }).resendCount,
    1,
  );
  assert.equal(
    resolveClaimInvitationState({
      claimStatus: "requested",
      deliveries: [delivery("sent")],
      tokens: [token("2026-12-21T10:00:00.000Z")],
      auditEvents: [{
        id: 2,
        action: "claim.invitation_resent",
        metadata: { outboxId: 2 },
        createdAt: new Date("2026-12-22T11:00:00.000Z"),
      }],
      now,
    }).resendCount,
    1,
  );
});

test("pending delivery takes precedence over an expired prior token", () => {
  assert.equal(
    resolve({
      deliveries: [delivery("queued", 2)],
      tokens: [token("2026-12-21T10:00:00.000Z")],
    }).status,
    "pending",
  );
});

test("revocation without a queued or sent invitation remains not invited", () => {
  const result = resolveClaimInvitationState({
    claimStatus: "requested",
    deliveries: [],
    tokens: [],
    auditEvents: [{
      id: 1,
      action: "claim.invitations_revoked",
      metadata: null,
      createdAt: now,
    }],
    now,
  });
  assert.equal(result.status, "not_invited");
});

test("queue decisions avoid duplicates and enforce explicit send/resend intent", () => {
  assert.deepEqual(
    decideClaimInvitationQueue({
      intent: "send",
      hasPreviousInvitation: false,
      hasPendingDelivery: false,
    }),
    { action: "queue", isResend: false },
  );
  assert.deepEqual(
    decideClaimInvitationQueue({
      intent: "resend",
      hasPreviousInvitation: true,
      hasPendingDelivery: true,
    }),
    { action: "already_pending" },
  );
  assert.equal(
    decideClaimInvitationQueue({
      intent: "send",
      hasPreviousInvitation: true,
      hasPendingDelivery: false,
    }).action,
    "conflict",
  );
  assert.equal(
    decideClaimInvitationQueue({
      intent: "resend",
      hasPreviousInvitation: false,
      hasPendingDelivery: false,
    }).action,
    "conflict",
  );
  assert.deepEqual(
    decideClaimInvitationQueue({
      hasPreviousInvitation: true,
      hasPendingDelivery: false,
    }),
    { action: "queue", isResend: true },
  );
});

test("bulk counts distinguish delivered, pending and terminal invitation states", () => {
  assert.deepEqual(
    countBulkInvitationStates(
      [
        "not_invited",
        "invitation_sent",
        "pending",
        "claimed",
        "expired",
        "failed",
        "revoked",
      ],
      2,
      3,
    ),
    {
      eligible: 7,
      notInvited: 1,
      invited: 1,
      pending: 1,
      claimed: 1,
      expired: 1,
      failed: 1,
      revoked: 1,
      notEligibleWithoutEmail: 2,
      notIssued: 3,
    },
  );
});
