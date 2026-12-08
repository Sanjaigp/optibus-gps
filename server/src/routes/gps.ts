import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { verifyBusApiKey } from "../middleware/auth.js";
import { detectPassedSequence } from "../services/geo.js";
import { broadcastBusUpdate } from "../sockets/index.js";
import { AppError, extractClientIp } from "../utils/http.js";

const gpsSchema = z.object({
  busNumber: z.string().min(1).max(32),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  speedKmh: z.number().finite().min(0).max(200).default(0),
  heading: z.number().finite().min(0).max(360).default(0),
  fix: z.boolean().default(true),
  signal: z.number().int().optional(),
});

export const gpsRouter = Router();

gpsRouter.post("/gps", async (req, res, next) => {
  try {
    const apiKey = req.header("x-api-key");
    if (!apiKey) {
      throw new AppError(401, "MISSING_API_KEY", "x-api-key header is required");
    }

    const parsed = gpsSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        "INVALID_COORDINATES",
        parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ")
      );
    }

    const body = parsed.data;
    const bus = await verifyBusApiKey(body.busNumber, apiKey);
    if (!bus) {
      throw new AppError(401, "INVALID_API_KEY", "Invalid busNumber or x-api-key");
    }

    const ipAddress = extractClientIp(req);
    const now = new Date();

    await prisma.device.upsert({
      where: { busId_type: { busId: bus.id, type: "gps" } },
      update: {
        ipAddress,
        lastSeenAt: now,
        gpsFix: body.fix,
        ...(body.signal !== undefined ? { signal: body.signal } : {}),
      },
      create: {
        busId: bus.id,
        type: "gps",
        ipAddress,
        lastSeenAt: now,
        gpsFix: body.fix,
        signal: body.signal,
      },
    });

    if (!body.fix) {
      await broadcastBusUpdate(bus.id);
      return res.status(422).json({
        error: "No GPS fix; retaining previous position",
        code: "NO_GPS_FIX",
      });
    }

    await prisma.location.create({
      data: {
        busId: bus.id,
        lat: body.lat,
        lng: body.lng,
        speedKmh: body.speedKmh,
        heading: body.heading,
        fix: true,
        recordedAt: now,
      },
    });

    // Update stop progression on active trip if within 60m of an upcoming stop
    const activeTrip = await prisma.trip.findFirst({
      where: { busId: bus.id, status: "active" },
      include: {
        route: { include: { stops: true } },
      },
    });

    if (activeTrip) {
      const nextPassed = detectPassedSequence(
        { lat: body.lat, lng: body.lng },
        activeTrip.route.stops,
        activeTrip.direction,
        activeTrip.lastPassedSequence
      );
      if (nextPassed !== activeTrip.lastPassedSequence) {
        await prisma.trip.update({
          where: { id: activeTrip.id },
          data: { lastPassedSequence: nextPassed },
        });
      }
    }

    const card = await broadcastBusUpdate(bus.id);
    return res.json({ ok: true, bus: card });
  } catch (err) {
    next(err);
  }
});
