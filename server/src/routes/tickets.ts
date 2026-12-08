import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireConductorAuth } from "../middleware/auth.js";
import { issueTicketIdempotent } from "../services/ticketService.js";
import { broadcastBusUpdate } from "../sockets/index.js";
import { AppError } from "../utils/http.js";

const ticketItemSchema = z.object({
  tripId: z.string().min(1),
  fromStopId: z.string().min(1),
  toStopId: z.string().min(1),
  passengerCount: z.number().int().min(1).max(100),
  fare: z.number().finite().min(0),
  isPass: z.boolean().default(false),
  clientId: z.string().uuid(),
  issuedAt: z.string().datetime().optional(),
});

const bulkTicketSchema = z.union([
  z.array(ticketItemSchema).min(1).max(500),
  z.object({ tickets: z.array(ticketItemSchema).min(1).max(500) }),
]);

const dropOffSchema = z.object({
  tripId: z.string().min(1),
  count: z.number().int().min(1).max(100),
  stopId: z.string().min(1).optional().nullable(),
});

export const ticketsRouter = Router();

ticketsRouter.post("/tickets", requireConductorAuth, async (req, res, next) => {
  try {
    const data = ticketItemSchema.parse(req.body);
    const busId = req.conductor!.busId;

    const { ticket, duplicate } = await issueTicketIdempotent({
      ...data,
      busId,
    });

    const card = await broadcastBusUpdate(busId);
    res.status(duplicate ? 200 : 201).json({
      ticket,
      duplicate,
      bus: card,
    });
  } catch (err) {
    next(err);
  }
});

ticketsRouter.post("/tickets/bulk", requireConductorAuth, async (req, res, next) => {
  try {
    const parsed = bulkTicketSchema.parse(req.body);
    const items = Array.isArray(parsed) ? parsed : parsed.tickets;
    const busId = req.conductor!.busId;

    const results = [];
    let createdCount = 0;
    let duplicateCount = 0;

    for (const item of items) {
      const result = await issueTicketIdempotent({ ...item, busId });
      if (result.duplicate) duplicateCount++;
      else createdCount++;
      results.push({ clientId: item.clientId, duplicate: result.duplicate, ticket: result.ticket });
    }

    const card = await broadcastBusUpdate(busId);
    res.status(200).json({
      createdCount,
      duplicateCount,
      results,
      bus: card,
    });
  } catch (err) {
    next(err);
  }
});

ticketsRouter.post("/dropoff", requireConductorAuth, async (req, res, next) => {
  try {
    const data = dropOffSchema.parse(req.body);
    const busId = req.conductor!.busId;

    const trip = await prisma.trip.findUnique({ where: { id: data.tripId } });
    if (!trip || trip.busId !== busId || trip.status !== "active") {
      throw new AppError(404, "ACTIVE_TRIP_NOT_FOUND", "Active trip not found for this bus");
    }

    const dropOff = await prisma.dropOff.create({
      data: {
        tripId: data.tripId,
        count: data.count,
        stopId: data.stopId ?? null,
      },
    });

    const card = await broadcastBusUpdate(busId);
    res.status(201).json({ dropOff, bus: card });
  } catch (err) {
    next(err);
  }
});
