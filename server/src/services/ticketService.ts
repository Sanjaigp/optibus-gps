import crypto from "node:crypto";
import { prisma } from "../db.js";
import { AppError } from "../utils/http.js";

export interface IssueTicketInput {
  tripId: string;
  busId: string;
  fromStopId: string;
  toStopId: string;
  passengerCount: number;
  fare: number;
  isPass: boolean;
  clientId: string;
  issuedAt?: string;
}

export interface IssueTicketResult {
  ticket: any;
  duplicate: boolean;
}

function generateTicketNumber(): string {
  const short = crypto.randomBytes(3).toString("hex").toUpperCase();
  const ts = Date.now().toString().slice(-4);
  return `OB-${ts}-${short}`;
}

export async function issueTicketIdempotent(input: IssueTicketInput): Promise<IssueTicketResult> {
  const existing = await prisma.ticket.findUnique({
    where: { clientId: input.clientId },
    include: {
      fromStop: { select: { id: true, name: true, sequence: true } },
      toStop: { select: { id: true, name: true, sequence: true } },
    },
  });

  if (existing) {
    return { ticket: existing, duplicate: true };
  }

  const trip = await prisma.trip.findUnique({
    where: { id: input.tripId },
  });

  if (!trip || trip.busId !== input.busId) {
    throw new AppError(404, "TRIP_NOT_FOUND", "Trip not found for this bus");
  }

  const effectiveFare = input.isPass ? 0 : Math.max(0, input.fare);

  try {
    const ticket = await prisma.ticket.create({
      data: {
        ticketNumber: generateTicketNumber(),
        clientId: input.clientId,
        tripId: input.tripId,
        busId: input.busId,
        fromStopId: input.fromStopId,
        toStopId: input.toStopId,
        passengerCount: input.passengerCount,
        fare: effectiveFare,
        isPass: input.isPass,
        issuedAt: input.issuedAt ? new Date(input.issuedAt) : new Date(),
      },
      include: {
        fromStop: { select: { id: true, name: true, sequence: true } },
        toStop: { select: { id: true, name: true, sequence: true } },
      },
    });
    return { ticket, duplicate: false };
  } catch (err: any) {
    // Handle concurrent race with same clientId safely
    if (err?.code === "P2002") {
      const raced = await prisma.ticket.findUnique({
        where: { clientId: input.clientId },
        include: {
          fromStop: { select: { id: true, name: true, sequence: true } },
          toStop: { select: { id: true, name: true, sequence: true } },
        },
      });
      if (raced) return { ticket: raced, duplicate: true };
    }
    throw err;
  }
}
