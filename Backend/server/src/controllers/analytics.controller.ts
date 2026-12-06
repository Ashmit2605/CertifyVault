import type { NextFunction, Request, Response } from "express";
import { CertificateServiceError } from "../services/certificate.service.js";
import { getIssuerAnalytics } from "../services/analytics.service.js";

export async function getAnalytics(req: Request, res: Response, next: NextFunction) {
  const clerkUserId = res.locals.clerkUserId;
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  try {
    const data = await getIssuerAnalytics(clerkUserId, req.query.days);
    res.json({ success: true, data });
  } catch (error) {
    if (error instanceof CertificateServiceError) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
}
