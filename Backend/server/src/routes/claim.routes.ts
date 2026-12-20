import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  completeClaim,
  completeClaimCodeController,
  discoverCredentials,
  publicVerifyClaimInvitation,
  verifyClaimCodeController,
  verifyClaim,
} from "../controllers/credential-lifecycle.controller.js";
import { authMiddleware } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/requireRole.middleware.js";

const router = Router();
const claimCodeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
router.post("/invitation/verify", publicVerifyClaimInvitation);
router.use(authMiddleware, requireRole("holder"));
router.post("/discover", discoverCredentials);
router.post("/code/verify", claimCodeLimiter, verifyClaimCodeController);
router.post("/code/complete", claimCodeLimiter, completeClaimCodeController);

export const credentialClaimRouter = Router();
credentialClaimRouter.use(authMiddleware, requireRole("holder"));
credentialClaimRouter.post("/verify-token", verifyClaim);
credentialClaimRouter.post("/complete", completeClaim);

export default router;
