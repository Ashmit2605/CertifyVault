import type { NextFunction, Request, Response } from "express";
import {
  getAdminAuditLogs,
  getAdminBlockchainSnapshot,
  getAdminOverview,
  getAdminSecuritySnapshot,
} from "../services/admin-dashboard.service.js";

function parsePageValue(value: unknown, fallback: number, maximum: number) {
  if (value === undefined) return fallback;
  if (typeof value !== "string") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= maximum
    ? parsed
    : null;
}

function readPagination(req: Request, res: Response) {
  const page = parsePageValue(req.query.page, 1, 1_000_000);
  const pageSize = parsePageValue(req.query.pageSize, 10, 100);
  if (page === null || pageSize === null) {
    res.status(400).json({
      success: false,
      message: "Page must be a positive integer and page size must be from 1 to 100.",
    });
    return null;
  }
  return { page, pageSize };
}

export async function readAdminOverview(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json({ success: true, data: await getAdminOverview() });
  } catch (error) {
    next(error);
  }
}

export async function readAdminSecurity(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const pagination = readPagination(req, res);
  if (!pagination) return;

  try {
    res.json({
      success: true,
      data: await getAdminSecuritySnapshot(pagination),
    });
  } catch (error) {
    next(error);
  }
}

export async function readAdminBlockchain(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const pagination = readPagination(req, res);
  if (!pagination) return;

  try {
    res.json({
      success: true,
      data: await getAdminBlockchainSnapshot(pagination),
    });
  } catch (error) {
    next(error);
  }
}

export async function readAdminAuditLogs(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const pagination = readPagination(req, res);
  if (!pagination) return;

  if (req.query.search !== undefined && typeof req.query.search !== "string") {
    res.status(400).json({
      success: false,
      message: "Audit log search must be a string.",
    });
    return;
  }
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  if (search.length > 200) {
    res.status(400).json({
      success: false,
      message: "Audit log search must be 200 characters or fewer.",
    });
    return;
  }

  try {
    const data = await getAdminAuditLogs({
      ...pagination,
      ...(search ? { search } : {}),
    });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}
