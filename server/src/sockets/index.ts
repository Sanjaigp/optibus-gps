import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer } from "socket.io";
import { env } from "../config/env.js";
import { prisma } from "../db.js";
import { isDeviceOnline } from "../services/deviceStatus.js";
import { getLiveBusCard, type LiveBusCard } from "../services/liveState.js";

let io: SocketIOServer | null = null;
const lastOnlineState = new Map<string, { gps: boolean; ticket: boolean }>();

export function initSocketIO(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.corsOrigins,
      methods: ["GET", "POST"],
    },
  });

  io.on("connection", (socket) => {
    socket.on("subscribe:bus", (busId: string) => {
      if (typeof busId === "string") socket.join(`bus:${busId}`);
    });
  });

  // Periodic check every 5 seconds to emit bus:offline when a device crosses timeout
  const interval = setInterval(async () => {
    try {
      const devices = await prisma.device.findMany();
      const now = new Date();
      const byBus = new Map<string, { gps: boolean; ticket: boolean }>();

      for (const dev of devices) {
        const current = byBus.get(dev.busId) ?? { gps: false, ticket: false };
        if (dev.type === "gps") {
          current.gps = isDeviceOnline("gps", dev.lastSeenAt, now);
        } else if (dev.type === "ticket") {
          current.ticket = isDeviceOnline("ticket", dev.lastSeenAt, now);
        }
        byBus.set(dev.busId, current);
      }

      for (const [busId, status] of byBus.entries()) {
        const prev = lastOnlineState.get(busId);
        if (prev && ((prev.gps && !status.gps) || (prev.ticket && !status.ticket))) {
          const card = await getLiveBusCard(busId);
          if (card) {
            io?.emit("bus:offline", {
              busId: card.busId,
              busNumber: card.busNumber,
              gpsOnline: card.gpsOnline,
              ticketOnline: card.ticketOnline,
              card,
            });
            io?.emit("bus:update", card);
          }
        }
        lastOnlineState.set(busId, status);
      }
    } catch {
      // Keep interval alive on transient DB error
    }
  }, 5000);
  interval.unref();

  return io;
}

export function getIO(): SocketIOServer | null {
  return io;
}

export async function broadcastBusUpdate(busId: string): Promise<LiveBusCard | null> {
  const card = await getLiveBusCard(busId);
  if (card) {
    lastOnlineState.set(busId, { gps: card.gpsOnline, ticket: card.ticketOnline });
    io?.emit("bus:update", card);
  }
  return card;
}

export function emitTripStarted(payload: {
  tripId: string;
  busId: string;
  busNumber: string;
  routeId: string;
  direction: string;
}) {
  io?.emit("trip:started", payload);
}

export function emitTripEnded(payload: {
  tripId: string;
  busId: string;
  busNumber: string;
  summary: { tickets: number; passengers: number; revenue: number };
}) {
  io?.emit("trip:ended", payload);
}
