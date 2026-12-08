import { Router } from "express";
import { prisma } from "../db.js";
import { getLiveBuses } from "../services/liveState.js";

export const reportsRouter = Router();

reportsRouter.get("/reports/daily", async (req, res, next) => {
  try {
    const dateStr =
      typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : new Date().toISOString().slice(0, 10);

    const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
    const dayEnd = new Date(`${dateStr}T23:59:59.999Z`);

    const tickets = await prisma.ticket.findMany({
      where: {
        issuedAt: { gte: dayStart, lte: dayEnd },
      },
      include: {
        bus: { select: { id: true, busNumber: true } },
        trip: {
          include: {
            route: { select: { id: true, routeNumber: true, name: true, color: true } },
          },
        },
      },
    });

    const byRouteMap = new Map<
      string,
      { routeId: string; routeNumber: string; routeName: string; color: string; tickets: number; passengers: number; revenue: number }
    >();
    const byBusMap = new Map<
      string,
      { busId: string; busNumber: string; tickets: number; passengers: number; revenue: number }
    >();

    let totalTickets = 0;
    let totalPassengers = 0;
    let totalRevenue = 0;

    for (const tk of tickets) {
      totalTickets += 1;
      totalPassengers += tk.passengerCount;
      totalRevenue += tk.fare;

      const route = tk.trip.route;
      const rEntry = byRouteMap.get(route.id) ?? {
        routeId: route.id,
        routeNumber: route.routeNumber,
        routeName: route.name,
        color: route.color,
        tickets: 0,
        passengers: 0,
        revenue: 0,
      };
      rEntry.tickets += 1;
      rEntry.passengers += tk.passengerCount;
      rEntry.revenue = Number((rEntry.revenue + tk.fare).toFixed(2));
      byRouteMap.set(route.id, rEntry);

      const bEntry = byBusMap.get(tk.bus.id) ?? {
        busId: tk.bus.id,
        busNumber: tk.bus.busNumber,
        tickets: 0,
        passengers: 0,
        revenue: 0,
      };
      bEntry.tickets += 1;
      bEntry.passengers += tk.passengerCount;
      bEntry.revenue = Number((bEntry.revenue + tk.fare).toFixed(2));
      byBusMap.set(tk.bus.id, bEntry);
    }

    res.json({
      date: dateStr,
      totals: {
        tickets: totalTickets,
        passengers: totalPassengers,
        revenue: Number(totalRevenue.toFixed(2)),
      },
      byRoute: Array.from(byRouteMap.values()).sort((a, b) => b.revenue - a.revenue),
      byBus: Array.from(byBusMap.values()).sort((a, b) => b.revenue - a.revenue),
    });
  } catch (err) {
    next(err);
  }
});

reportsRouter.get("/reports/crowded", async (_req, res, next) => {
  try {
    const [liveBuses, routes, recentTickets] = await Promise.all([
      getLiveBuses(),
      prisma.route.findMany({ include: { stops: true } }),
      prisma.ticket.findMany({
        include: {
          fromStop: { select: { id: true, name: true, routeId: true } },
          trip: { select: { routeId: true } },
        },
        orderBy: { issuedAt: "desc" },
        take: 1000,
      }),
    ]);

    const routeOccupancy = routes.map((route) => {
      const busesOnRoute = liveBuses.filter((b) => b.routeId === route.id);
      const totalPassengers = busesOnRoute.reduce((s, b) => s + b.passengers, 0);
      const totalCapacity = busesOnRoute.reduce((s, b) => s + b.capacity, 0);
      const liveOccupancyPct =
        totalCapacity > 0 ? Math.round((totalPassengers / totalCapacity) * 100) : 0;
      const ticketPassengers = recentTickets
        .filter((t) => t.trip.routeId === route.id)
        .reduce((s, t) => s + t.passengerCount, 0);

      return {
        routeId: route.id,
        routeNumber: route.routeNumber,
        routeName: route.name,
        color: route.color,
        activeBuses: busesOnRoute.length,
        livePassengers: totalPassengers,
        totalCapacity,
        liveOccupancyPct,
        recentBoardings: ticketPassengers,
      };
    });

    routeOccupancy.sort(
      (a, b) => b.liveOccupancyPct - a.liveOccupancyPct || b.recentBoardings - a.recentBoardings
    );

    const stopMap = new Map<
      string,
      { stopId: string; stopName: string; routeNumber: string; routeName: string; boardings: number }
    >();
    const routeLookup = new Map(routes.map((r) => [r.id, r]));

    for (const tk of recentTickets) {
      const route = routeLookup.get(tk.fromStop.routeId);
      const existing = stopMap.get(tk.fromStop.id) ?? {
        stopId: tk.fromStop.id,
        stopName: tk.fromStop.name,
        routeNumber: route?.routeNumber ?? "-",
        routeName: route?.name ?? "-",
        boardings: 0,
      };
      existing.boardings += tk.passengerCount;
      stopMap.set(tk.fromStop.id, existing);
    }

    const crowdedStops = Array.from(stopMap.values())
      .sort((a, b) => b.boardings - a.boardings)
      .slice(0, 10);

    res.json({
      crowdedRoutes: routeOccupancy,
      crowdedStops,
    });
  } catch (err) {
    next(err);
  }
});
