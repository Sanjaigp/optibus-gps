import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { invalidateBusApiKeyCache, requireAdminAuth } from "../middleware/auth.js";
import { isDeviceOnline } from "../services/deviceStatus.js";
import { AppError } from "../utils/http.js";

const createBusSchema = z.object({
  busNumber: z.string().min(2).max(32),
  capacity: z.number().int().min(10).max(120).default(50),
  status: z.enum(["active", "maintenance", "inactive"]).default("active"),
});

const updateBusSchema = z.object({
  busNumber: z.string().min(2).max(32).optional(),
  capacity: z.number().int().min(10).max(120).optional(),
  status: z.enum(["active", "maintenance", "inactive"]).optional(),
});

const createRouteSchema = z.object({
  routeNumber: z.string().min(1).max(20),
  name: z.string().min(2).max(100),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#2563eb"),
  baseFare: z.number().min(0).default(10),
  perStopFare: z.number().min(0).default(5),
});

const updateRouteSchema = z.object({
  routeNumber: z.string().min(1).max(20).optional(),
  name: z.string().min(2).max(100).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  baseFare: z.number().min(0).optional(),
  perStopFare: z.number().min(0).optional(),
});

const stopSchema = z.object({
  name: z.string().min(1).max(80),
  sequence: z.number().int().min(1),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});

const createConductorSchema = z.object({
  name: z.string().min(2).max(60),
  busId: z.string().min(1),
  pin: z.string().min(4).max(12),
});

function generatePlainApiKey(): string {
  return `ob_key_${crypto.randomBytes(16).toString("hex")}`;
}

export const adminRouter = Router();
adminRouter.use("/admin", requireAdminAuth);

adminRouter.get("/admin/overview", async (_req, res, next) => {
  try {
    const now = new Date();
    const [buses, routes, devices, conductors] = await Promise.all([
      prisma.bus.findMany({
        orderBy: { busNumber: "asc" },
        select: { id: true, busNumber: true, capacity: true, status: true, createdAt: true },
      }),
      prisma.route.findMany({
        orderBy: { routeNumber: "asc" },
        include: {
          fareRule: true,
          stops: { orderBy: { sequence: "asc" } },
        },
      }),
      prisma.device.findMany({
        include: { bus: { select: { id: true, busNumber: true } } },
        orderBy: { lastSeenAt: "desc" },
      }),
      prisma.conductor.findMany({
        include: { bus: { select: { id: true, busNumber: true } } },
      }),
    ]);

    const enrichedDevices = devices.map((d) => ({
      id: d.id,
      busId: d.busId,
      busNumber: d.bus.busNumber,
      type: d.type,
      ipAddress: d.ipAddress,
      lastSeenAt: d.lastSeenAt,
      gpsFix: d.gpsFix,
      online: isDeviceOnline(d.type === "gps" ? "gps" : "ticket", d.lastSeenAt, now),
    }));

    res.json({
      buses,
      routes,
      devices: enrichedDevices,
      conductors: conductors.map((c) => ({
        id: c.id,
        name: c.name,
        busId: c.busId,
        busNumber: c.bus.busNumber,
      })),
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/admin/buses", async (req, res, next) => {
  try {
    const data = createBusSchema.parse(req.body);
    const apiKey = generatePlainApiKey();
    const apiKeyHash = await bcrypt.hash(apiKey, 10);

    const bus = await prisma.bus.create({
      data: {
        busNumber: data.busNumber.trim().toUpperCase(),
        capacity: data.capacity,
        status: data.status,
        apiKeyHash,
      },
      select: { id: true, busNumber: true, capacity: true, status: true, createdAt: true },
    });

    res.status(201).json({ bus, apiKey });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch("/admin/buses/:id", async (req, res, next) => {
  try {
    const data = updateBusSchema.parse(req.body);
    const bus = await prisma.bus.update({
      where: { id: req.params.id },
      data: {
        ...(data.busNumber ? { busNumber: data.busNumber.trim().toUpperCase() } : {}),
        ...(data.capacity !== undefined ? { capacity: data.capacity } : {}),
        ...(data.status ? { status: data.status } : {}),
      },
      select: { id: true, busNumber: true, capacity: true, status: true },
    });
    res.json({ bus });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/admin/buses/:id/regenerate-key", async (req, res, next) => {
  try {
    const apiKey = generatePlainApiKey();
    const apiKeyHash = await bcrypt.hash(apiKey, 10);

    const bus = await prisma.bus.update({
      where: { id: req.params.id },
      data: { apiKeyHash },
      select: { id: true, busNumber: true },
    });

    invalidateBusApiKeyCache(bus.id);
    res.json({ bus, apiKey });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/admin/routes", async (req, res, next) => {
  try {
    const data = createRouteSchema.parse(req.body);
    const route = await prisma.route.create({
      data: {
        routeNumber: data.routeNumber.trim().toUpperCase(),
        name: data.name.trim(),
        color: data.color,
        fareRule: {
          create: {
            baseFare: data.baseFare,
            perStopFare: data.perStopFare,
          },
        },
      },
      include: { fareRule: true, stops: true },
    });
    res.status(201).json({ route });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch("/admin/routes/:id", async (req, res, next) => {
  try {
    const data = updateRouteSchema.parse(req.body);
    const route = await prisma.route.update({
      where: { id: req.params.id },
      data: {
        ...(data.routeNumber ? { routeNumber: data.routeNumber.trim().toUpperCase() } : {}),
        ...(data.name ? { name: data.name.trim() } : {}),
        ...(data.color ? { color: data.color } : {}),
        ...(data.baseFare !== undefined || data.perStopFare !== undefined
          ? {
              fareRule: {
                upsert: {
                  create: {
                    baseFare: data.baseFare ?? 10,
                    perStopFare: data.perStopFare ?? 5,
                  },
                  update: {
                    ...(data.baseFare !== undefined ? { baseFare: data.baseFare } : {}),
                    ...(data.perStopFare !== undefined ? { perStopFare: data.perStopFare } : {}),
                  },
                },
              },
            }
          : {}),
      },
      include: { fareRule: true, stops: { orderBy: { sequence: "asc" } } },
    });
    res.json({ route });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/admin/routes/:id/stops", async (req, res, next) => {
  try {
    const data = stopSchema.parse(req.body);
    const route = await prisma.route.findUnique({ where: { id: req.params.id } });
    if (!route) throw new AppError(404, "ROUTE_NOT_FOUND", "Route not found");

    const stop = await prisma.stop.create({
      data: {
        routeId: route.id,
        name: data.name.trim(),
        sequence: data.sequence,
        lat: data.lat,
        lng: data.lng,
      },
    });
    res.status(201).json({ stop });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch("/admin/stops/:id", async (req, res, next) => {
  try {
    const data = stopSchema.partial().parse(req.body);
    const stop = await prisma.stop.update({
      where: { id: req.params.id },
      data,
    });
    res.json({ stop });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete("/admin/stops/:id", async (req, res, next) => {
  try {
    await prisma.stop.delete({ where: { id: req.params.id } });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/admin/conductors", async (req, res, next) => {
  try {
    const data = createConductorSchema.parse(req.body);
    const pinHash = await bcrypt.hash(data.pin, 10);
    const conductor = await prisma.conductor.create({
      data: {
        name: data.name.trim(),
        busId: data.busId,
        pinHash,
      },
      select: { id: true, name: true, busId: true },
    });
    res.status(201).json({ conductor });
  } catch (err) {
    next(err);
  }
});
