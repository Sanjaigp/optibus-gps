import { Router } from "express";
import { prisma } from "../db.js";
import { calculateEtaSeconds } from "../services/eta.js";
import { distanceAlongRouteMeters } from "../services/geo.js";
import { getLiveBuses } from "../services/liveState.js";
import { AppError } from "../utils/http.js";

export const busesRouter = Router();

busesRouter.get("/buses/live", async (_req, res, next) => {
  try {
    const buses = await getLiveBuses();
    res.json({ buses });
  } catch (err) {
    next(err);
  }
});

busesRouter.get("/buses/approaching", async (req, res, next) => {
  try {
    const routeId = typeof req.query.routeId === "string" ? req.query.routeId : "";
    const stopId = typeof req.query.stopId === "string" ? req.query.stopId : "";

    if (!routeId || !stopId) {
      throw new AppError(400, "MISSING_PARAMS", "routeId and stopId are required");
    }

    const route = await prisma.route.findUnique({
      where: { id: routeId },
      include: { stops: { orderBy: { sequence: "asc" } } },
    });
    if (!route) {
      throw new AppError(404, "ROUTE_NOT_FOUND", "Route not found");
    }

    const liveBuses = await getLiveBuses();
    const matching = [];

    for (const bus of liveBuses) {
      if (bus.routeId !== routeId || bus.lat === null || bus.lng === null || !bus.direction) {
        continue;
      }

      const distMeters = distanceAlongRouteMeters(
        { lat: bus.lat, lng: bus.lng },
        route.stops,
        bus.direction,
        bus.lastPassedSequence,
        stopId
      );

      if (distMeters === null) continue;

      const etaSeconds = calculateEtaSeconds(distMeters, bus.speedKmh);
      matching.push({
        ...bus,
        distanceToStopMeters: Math.round(distMeters),
        etaToStopSeconds: etaSeconds,
        seatsAvailable: Math.max(0, bus.capacity - bus.passengers),
      });
    }

    matching.sort((a, b) => a.etaToStopSeconds - b.etaToStopSeconds);
    res.json({ buses: matching });
  } catch (err) {
    next(err);
  }
});

busesRouter.get("/buses/:id/history", async (req, res, next) => {
  try {
    const bus = await prisma.bus.findUnique({
      where: { id: req.params.id },
      select: { id: true, busNumber: true, capacity: true, status: true },
    });
    if (!bus) {
      throw new AppError(404, "BUS_NOT_FOUND", "Bus not found");
    }

    const dateStr =
      typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : new Date().toISOString().slice(0, 10);

    const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
    const dayEnd = new Date(`${dateStr}T23:59:59.999Z`);

    const [locations, trips] = await Promise.all([
      prisma.location.findMany({
        where: {
          busId: bus.id,
          recordedAt: { gte: dayStart, lte: dayEnd },
        },
        orderBy: { recordedAt: "asc" },
        take: 2000,
      }),
      prisma.trip.findMany({
        where: {
          busId: bus.id,
          startedAt: { gte: dayStart, lte: dayEnd },
        },
        orderBy: { startedAt: "desc" },
        include: {
          route: { include: { stops: { orderBy: { sequence: "asc" } } } },
          tickets: true,
        },
      }),
    ]);

    res.json({
      bus,
      date: dateStr,
      locations,
      trips: trips.map((t) => ({
        id: t.id,
        routeId: t.routeId,
        routeNumber: t.route.routeNumber,
        routeName: t.route.name,
        routeColor: t.route.color,
        direction: t.direction,
        status: t.status,
        startedAt: t.startedAt,
        endedAt: t.endedAt,
        tickets: t.tickets.length,
        passengers: t.tickets.reduce((s, tk) => s + tk.passengerCount, 0),
        revenue: Number(t.tickets.reduce((s, tk) => s + tk.fare, 0).toFixed(2)),
        stops: t.route.stops,
      })),
    });
  } catch (err) {
    next(err);
  }
});
