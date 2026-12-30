import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import "dotenv/config";

import authRoutes from "./routes/auth.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import blockchainRoutes from "./routes/blockchain.routes.js";
import certificateRoutes from "./routes/certificate.routes.js";
import issuerRoutes from "./routes/issuer.routes.js";
import holderRoutes from "./routes/holder.routes.js";
import credentialClaimRoutes, { credentialClaimRouter } from "./routes/claim.routes.js";
import publicCredentialRoutes from "./routes/public-credential.routes.js";
import settingsRoutes from "./routes/settings.routes.js";
import verificationRoutes from "./routes/verification.routes.js";
import issuesRoutes from "./routes/issues.routes.js";
import {
  startBulkImportWorker,
  startInvitationOutboxWorker,
} from "./services/credential-lifecycle.service.js";
import { startCertificateRegistrationWorker } from "./services/certificate.service.js";
import { startBulkVerificationWorker } from "./services/bulk-verification.service.js";
import { pool } from "./db/index.js";

const app = express();

const allowedOrigins = (process.env.FRONTEND_URL ?? "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.disable("x-powered-by");

// Manual CORS — must be first, before helmet and rate limiter
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Credentials", "true");
  // Lets the website read the report filename.
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Authorization,Content-Type,X-File-Name,X-Asset-Type",
  );
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(express.json({ limit: "1mb" }));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: (req) =>
    req.method === "OPTIONS" ||
    /^\/api\/(?:issuer|holder|admin|certificates|settings|issues|verification)(?:\/|$)/.test(req.originalUrl),
});

// Authenticated dashboard routes get a much more generous limit because
// normal usage (page loads, polling, range changes) can easily exceed 120/15 min.
const dashboardLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: (req) => req.method === "OPTIONS",
});

app.use("/api", limiter);
app.use("/api/issuer", dashboardLimiter);
app.use("/api/holder", dashboardLimiter);
app.use("/api/admin", dashboardLimiter);
app.use("/api/certificates", dashboardLimiter);
app.use("/api/settings", dashboardLimiter);
app.use("/api/issues", dashboardLimiter);
app.use("/api/verification", dashboardLimiter);
app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch (error) {
    console.error("Readiness check failed:", error);
    res.status(503).json({ status: "unavailable", database: "unavailable" });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/certificates", certificateRoutes);
app.use("/api/issuer", issuerRoutes);
app.use("/api/holder", holderRoutes);
app.use("/api/blockchain", blockchainRoutes);
app.use("/api/public/credentials", publicCredentialRoutes);
app.use("/api/verification", verificationRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/issues", issuesRoutes);
app.use("/api/claims", credentialClaimRoutes);
app.use("/api/credential-claims", credentialClaimRouter);

app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (res.headersSent) {
      next(error);
      return;
    }

    if (
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      error.status === 413
    ) {
      res.status(413).json({
        success: false,
        message: "Profile images must be 4MB or smaller.",
      });
      return;
    }

    console.error("Unhandled API error:", error);
    res.status(500).json({
      success: false,
      message: "An unexpected server error occurred.",
    });
  },
);

const PORT = Number(process.env.PORT ?? 5000);

app.listen(PORT, () => {
  console.log(`🚀 Server running at: ${process.env.BACKEND_URL || `http://localhost:${PORT}`}`);
  console.log(`✅ Backend connected successfully `);
  startInvitationOutboxWorker();
  startBulkImportWorker();
  startBulkVerificationWorker();
  startCertificateRegistrationWorker();
});
