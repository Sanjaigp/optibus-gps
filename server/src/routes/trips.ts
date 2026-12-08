import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireConductorAuth } from "../middleware/auth.js";
import { broadcastBusUpdate, emitTripEnded, emitTripStarted } from "../sockets/index.js";
import { AppError } from "../utils/http.js";

const startTripSchema = z.object({
  routeId: z.string().min(1),
  direction: z.enum(["outbound", "inbound"]).default("outbound"),
});

export const tripsRouter = Router();

tripsRouter.get("/trips/active", requireConductorAuth, async (req, res, next) => {
  try {
    const busId = req.conductor!.busId;
    const trip = await prisma.trip.findFirst({
      where: { busId, status: "active" },
      orderBy: { startedAt: "desc" },
      include: {
        route: {
          include: {
            fareRule: true,
            stops: { orderBy: { sequence: "asc" } },
          },
        },
      },
    });

    const card = await broadcastBusUpdate(busId);
    res.json({ trip, bus: card });
  } catch (err) {
    next(err);
  }
});

tripsRouter.post("/trips/start", requireConductorAuth, async (req, res, next) => {
  try {
    const { routeId, direction } = startTripSchema.parse(req.body);
    const busId = req.conductor!.busId;

    const route = await prisma.route.findUnique({
      where: { id: routeId },
      include: {
        fareRule: true,
        stops: { orderBy: { sequence: "asc" } },
      },
    });

    if (!route) {
      throw new AppError(404, "ROUTE_NOT_FOUND", "Selected route does not exist");
    }

    // End any dangling active trip on the same bus before starting the new trip
    await prisma.trip.updateMany({
      where: { busId, status: "active" },
      data: { status: "ended", endedAt: new Date() },
    });

    const trip = await prisma.trip.create({
      data: {
        busId,
        routeId,
        direction,
        status: "active",
      },
      include: {
        route: {
          include: {
            fareRule: true,
            stops: { orderBy: { sequence: "asc" } },
          },
        },
      },
    });

    emitTripStarted({
      tripId: trip.id,
      busId,
      busNumber: req.conductor!.busNumber,
      routeId,
      direction,
    });

    const card = await broadcastBusUpdate(busId);
    res.status(201).json({ trip, bus: card });
  } catch (err) {
    next(err);
  }
});

tripsRouter.post("/trips/end", requireConductorAuth, async (req, res, next) => {
  try {
    const busId = req.conductor!.busId;
    const activeTrip = await prisma.trip.findFirst({
      where: { busId, status: "active" },
      orderBy: { startedAt: "desc" },
      include: { tickets: true },
    });

    if (!activeTrip) {
      throw new AppError(404, "NO_ACTIVE_TRIP", "No active trip found for this bus");
    }

    const endedTrip = await prisma.trip.update({
      where: { id: activeTrip.id },
      data: { status: "ended", endedAt: new Date() },
    });

    const summary = {
      tickets: activeTrip.tickets.length,
      passengers: activeTrip.tickets.reduce((s, t) => s + t.passengerCount, 0),
      revenue: Number(activeTrip.tickets.reduce((s, t) => s + t.fare, 0).toFixed(2)),
    };

    emitTripEnded({
      tripId: endedTrip.id,
      busId,
      busNumber: req.conductor!.busNumber,
      summary,
    });

    const card = await broadcastBusUpdate(busId);
    res.json({ trip: endedTrip, summary, bus: card });
  } catch (err) {
    next(err);
  }
});
