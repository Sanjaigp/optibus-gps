import bcrypt from "bcryptjs";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { prisma } from "../db.js";
import { AppError, extractClientIp } from "../utils/http.js";

export interface ConductorTokenPayload {
  role: "conductor";
  conductorId: string;
  busId: string;
  busNumber: string;
  name: string;
}

export interface AdminTokenPayload {
  role: "admin";
  adminId: string;
  email: string;
  name: string;
}

declare global {
  namespace Express {
    interface Request {
      bus?: { id: string; busNumber: string; capacity: number };
      conductor?: ConductorTokenPayload;
      admin?: AdminTokenPayload;
    }
  }
}

// Short-lived cache for verified busNumber + apiKey pairs to keep 3s GPS pings fast
const verifiedKeyCache = new Map<string, { busId: string; capacity: number; expiresAt: number }>();

export function invalidateBusApiKeyCache(busId: string) {
  for (const [key, entry] of verifiedKeyCache.entries()) {
    if (entry.busId === busId) {
      verifiedKeyCache.delete(key);
    }
  }
}

export async function verifyBusApiKey(
  busNumber: string,
  apiKey: string
): Promise<{ id: string; busNumber: string; capacity: number } | null> {
  const cacheKey = `${busNumber}:${apiKey}`;
  const cached = verifiedKeyCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { id: cached.busId, busNumber, capacity: cached.capacity };
  }

  const bus = await prisma.bus.findUnique({ where: { busNumber } });
  if (!bus) return null;

  const valid = await bcrypt.compare(apiKey, bus.apiKeyHash);
  if (!valid) return null;

  verifiedKeyCache.set(cacheKey, {
    busId: bus.id,
    capacity: bus.capacity,
    expiresAt: Date.now() + 5 * 60_000,
  });

  return { id: bus.id, busNumber: bus.busNumber, capacity: bus.capacity };
}

export async function requireConductorAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      throw new AppError(401, "UNAUTHORIZED", "Missing conductor bearer token");
    }

    const token = authHeader.slice(7);
    const decoded = jwt.verify(token, env.jwtSecret) as ConductorTokenPayload;
    if (decoded.role !== "conductor" || !decoded.busId) {
      throw new AppError(403, "FORBIDDEN", "Conductor access required");
    }

    req.conductor = decoded;

    // Record ticket machine IP & lastSeenAt on every authenticated conductor call
    const ipAddress = extractClientIp(req);
    await prisma.device.upsert({
      where: { busId_type: { busId: decoded.busId, type: "ticket" } },
      update: { ipAddress, lastSeenAt: new Date() },
      create: {
        busId: decoded.busId,
        type: "ticket",
        ipAddress,
        lastSeenAt: new Date(),
        gpsFix: true,
      },
    });

    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    next(new AppError(401, "INVALID_TOKEN", "Invalid or expired token"));
  }
}

export async function requireAdminAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      throw new AppError(401, "UNAUTHORIZED", "Missing admin bearer token");
    }
    const token = authHeader.slice(7);
    const decoded = jwt.verify(token, env.jwtSecret) as AdminTokenPayload;
    if (decoded.role !== "admin" || !decoded.adminId) {
      throw new AppError(403, "FORBIDDEN", "Admin access required");
    }
    req.admin = decoded;
    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    next(new AppError(401, "INVALID_TOKEN", "Invalid or expired admin token"));
  }
}
