import { Router } from "express";
import {
  readAdminAuditLogs,
  readAdminBlockchain,
  readAdminOverview,
  readAdminSecurity,
} from "../controllers/admin-dashboard.controller.js";
import { authMiddleware } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/requireRole.middleware.js";

const router = Router();

router.use(authMiddleware, requireRole("admin"));
router.get("/overview", readAdminOverview);
router.get("/security", readAdminSecurity);
router.get("/blockchain", readAdminBlockchain);
router.get("/audit-logs", readAdminAuditLogs);

export default router;
