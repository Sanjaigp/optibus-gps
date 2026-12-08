import bcrypt from "bcryptjs";
import { Router } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../config/env.js";
import { prisma } from "../db.js";
import { broadcastBusUpdate } from "../sockets/index.js";
import { AppError, extractClientIp } from "../utils/http.js";

const conductorLoginSchema = z.object({
  busNumber: z.string().min(1),
  pin: z.string().min(4).max(12),
});

const adminLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const authRouter = Router();

authRouter.post("/auth/login", async (req, res, next) => {
  try {
    const { busNumber, pin } = conductorLoginSchema.parse(req.body);

    const bus = await prisma.bus.findUnique({
      where: { busNumber: busNumber.trim().toUpperCase() },
      include: { conductors: true },
    });

    if (!bus) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid bus number or PIN");
    }

    let matchedConductor = null;
    for (const c of bus.conductors) {
      if (await bcrypt.compare(pin, c.pinHash)) {
        matchedConductor = c;
        break;
      }
    }

    if (!matchedConductor) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid bus number or PIN");
    }

    const ipAddress = extractClientIp(req);
    await prisma.device.upsert({
      where: { busId_type: { busId: bus.id, type: "ticket" } },
      update: { ipAddress, lastSeenAt: new Date() },
      create: {
        busId: bus.id,
        type: "ticket",
        ipAddress,
        lastSeenAt: new Date(),
        gpsFix: true,
      },
    });

    const token = jwt.sign(
      {
        role: "conductor",
        conductorId: matchedConductor.id,
        busId: bus.id,
        busNumber: bus.busNumber,
        name: matchedConductor.name,
      },
      env.jwtSecret,
      { expiresIn: "12h" }
    );

    await broadcastBusUpdate(bus.id);

    res.json({
      token,
      conductor: {
        id: matchedConductor.id,
        name: matchedConductor.name,
        busId: bus.id,
        busNumber: bus.busNumber,
        capacity: bus.capacity,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/auth/admin/login", async (req, res, next) => {
  try {
    const { email, password } = adminLoginSchema.parse(req.body);
    const admin = await prisma.admin.findUnique({ where: { email: email.toLowerCase() } });
    if (!admin || !(await bcrypt.compare(password, admin.passwordHash))) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const token = jwt.sign(
      {
        role: "admin",
        adminId: admin.id,
        email: admin.email,
        name: admin.name,
      },
      env.jwtSecret,
      { expiresIn: "12h" }
    );

    res.json({
      token,
      admin: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
      },
    });
  } catch (err) {
    next(err);
  }
});
