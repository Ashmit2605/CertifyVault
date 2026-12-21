import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import {
  getHolderIssue,
  getHolderIssues,
  getIssueAttachment,
  getIssueTypeOptions,
  patchIssuerIssueStatus,
  postHolderIssue,
} from "../controllers/issues.controller.js";
import { authMiddleware } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/requireRole.middleware.js";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const uploadIssueFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (file.mimetype === "application/pdf" || file.mimetype.startsWith("image/")) {
      callback(null, true);
      return;
    }
    callback(new Error("Upload a PDF or image file."));
  },
});

function handleIssueUpload(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  uploadIssueFile.single("file")(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({
        success: false,
        message: "Attachments must be 10 MB or smaller.",
      });
      return;
    }
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "The attachment could not be uploaded.",
    });
  });
}

const router = Router();
router.use(authMiddleware);
router.get("/types", requireRole("holder", "issuer"), getIssueTypeOptions);
router.get("/mine", requireRole("holder"), getHolderIssues);
router.post("/", requireRole("holder"), handleIssueUpload, postHolderIssue);
router.get("/:issueId", requireRole("holder"), getHolderIssue);
router.get(
  "/:issueId/attachments/:fileId",
  requireRole("holder", "issuer"),
  getIssueAttachment,
);

export default router;
