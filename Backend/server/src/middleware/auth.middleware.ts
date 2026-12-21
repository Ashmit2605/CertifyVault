import { verifyToken } from "@clerk/backend";
import type { NextFunction, Request, Response } from "express";

declare global {
  namespace Express {
    interface Locals {
      clerkUserId?: string;
    }
  }
}

export async function authMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (req.method === "OPTIONS") {
    next();
    return;
  }

  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) {
    res.status(503).json({
      success: false,
      message: "Authentication is not configured on the server.",
    });
    return;
  }

  const authorization = req.header("authorization");
  const [scheme, token] = authorization?.split(" ") ?? [];

  if (scheme?.toLowerCase() !== "bearer" || !token) {
    res.status(401).json({
      success: false,
      message: "A valid bearer token is required.",
    });
    return;
  }

  try {
    const configuredParties = [
      process.env.FRONTEND_URL,
      process.env.CLERK_AUTHORIZED_PARTIES,
    ]
      .filter(Boolean)
      .join(",");
    const authorizedParties = configuredParties
      .split(",")
      .map((origin) => {
        const value = origin.trim();
        return value ? new URL(value).origin : "";
      })
      .filter(Boolean);

    // Signature, expiry and issuer are always verified by Clerk.
    const claims = await verifyToken(token, { secretKey });

    // `azp` is the browser origin that requested the token. Browser sessions
    // (the website) always carry it, and it must be one of our origins.
    // Native sessions (the mobile app) have no origin, so Clerk issues their
    // tokens without `azp`; those are accepted as long as the signature is valid.
    const azp = typeof claims.azp === "string" ? claims.azp : undefined;
    if (azp && authorizedParties.length > 0 && !authorizedParties.includes(azp)) {
      res.status(401).json({
        success: false,
        message:
          "Clerk could not verify this session. Check that CLERK_AUTHORIZED_PARTIES contains the frontend origin.",
      });
      return;
    }

    if (!claims.sub) {
      res.status(401).json({
        success: false,
        message: "The authentication token has no user identity.",
      });
      return;
    }

    res.locals.clerkUserId = claims.sub;
    next();
  } catch (error) {
    const sessionExpired =
      error instanceof Error && /jwt is expired/i.test(error.message);

    if (sessionExpired) {
      res.status(401).json({
        success: false,
        message: "Your session has expired. Please refresh the page or sign in again.",
      });
      return;
    }

    console.error(
      "Clerk session verification failed:",
      error instanceof Error
        ? { name: error.name, message: error.message }
        : "Unknown verification error",
    );
    res.status(401).json({
      success: false,
      message:
        "Clerk could not verify this session. Check that the backend secret key matches the frontend Clerk instance and that CLERK_AUTHORIZED_PARTIES contains the frontend origin.",
    });
  }
}
