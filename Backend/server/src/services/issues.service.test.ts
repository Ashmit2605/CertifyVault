import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canTransitionIssueStatus } from "./issues.service.js";
import { detectIssueAttachmentType } from "./issue-attachment-storage.service.js";

describe("issue status transitions", () => {
  it("allows valid initial review and resolution transitions", () => {
    assert.equal(canTransitionIssueStatus("NEW", "UNDER_REVIEW"), true);
    assert.equal(canTransitionIssueStatus("NEW", "RESOLVED"), true);
    assert.equal(canTransitionIssueStatus("UNDER_REVIEW", "DECLINED"), true);
  });

  it("only allows closed issues to reopen into review", () => {
    assert.equal(canTransitionIssueStatus("RESOLVED", "UNDER_REVIEW"), true);
    assert.equal(canTransitionIssueStatus("DECLINED", "UNDER_REVIEW"), true);
    assert.equal(canTransitionIssueStatus("RESOLVED", "NEW"), false);
    assert.equal(canTransitionIssueStatus("DECLINED", "RESOLVED"), false);
    assert.equal(canTransitionIssueStatus("UNDER_REVIEW", "NEW"), false);
  });
});

describe("issue attachment type detection", () => {
  it("accepts files based on their content signature", () => {
    assert.deepEqual(
      detectIssueAttachmentType(Buffer.from("%PDF-1.7\n")),
      { mimeType: "application/pdf", extension: "pdf" },
    );
    assert.equal(detectIssueAttachmentType(Buffer.from("not an image")), null);
  });
});
