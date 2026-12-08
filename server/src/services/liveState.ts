import { prisma } from "../db.js";
import { isDeviceOnline } from "./deviceStatus.js";
import { calculateEtaSeconds } from "./eta.js";
import {
  distanceAlongRouteMeters,
  getNextStop,
  orderStopsForDirection,
  type OrderedStop,
} from "./geo.js";
import { calculateOccupancy } from "./occupancy.js";

export interface LiveStopSummary {
  id: string;
  name: string;
  sequence: number;
  lat: number;
  lng: number;
}

export interface LiveBusCard {
  busId: string;
  busNumber: string;
  status: string;
  activeTripId: string | null;
  routeId: string | null;
  routeNumber: string | null;
  routeName: string | null;
  routeColor: string | null;
  direction: string | null;
  lat: number | null;
  lng: number | null;
  speedKmh: number;
  heading: number;
  passengers: number;
  capacity: number;
  overCapacity: boolean;
  nextStop: LiveStopSummary | null;
  currentStop: LiveStopSummary | null;
  lastPassedSequence: number | null;
  etaSeconds: number | null;
  gpsOnline: boolean;
  ticketOnline: boolean;
  gpsFix: boolean;
  gpsIp: string | null;
  ticketIp: string | null;
  lastSeen: string | null;
  gpsLastSeen: string | null;
  ticketLastSeen: string | null;
  todayRevenue: number;
  todayTickets: number;
}

function buildBusCard(bus: any, now: Date, todayStats: { revenue: number; tickets: number }): LiveBusCard {
  const latestLoc = bus.locations[0] ?? null;
  const activeTrip = bus.trips[0] ?? null;
  const gpsDevice = bus.devices.find((d: any) => d.type === "gps") ?? null;
  const ticketDevice = bus.devices.find((d: any) => d.type === "ticket") ?? null;

  const gpsOnline = isDeviceOnline("gps", gpsDevice?.lastSeenAt, now);
  const ticketOnline = isDeviceOnline("ticket", ticketDevice?.lastSeenAt, now);
  const gpsFix = gpsDevice ? gpsDevice.gpsFix : latestLoc?.fix ?? false;

  const speedKmh = latestLoc ? Number(latestLoc.speedKmh.toFixed(1)) : 0;
  const lat = latestLoc?.lat ?? null;
  const lng = latestLoc?.lng ?? null;

  let passengers = 0;
  let overCapacity = false;
  let nextStop: LiveStopSummary | null = null;
  let currentStop: LiveStopSummary | null = null;
  let etaSeconds: number | null = null;

  if (activeTrip) {
    const stops: OrderedStop[] = activeTrip.route?.stops ?? [];
    const ordered = orderStopsForDirection(stops, activeTrip.direction);

    const occ = calculateOccupancy({
      tickets: activeTrip.tickets.map((t: any) => ({
        passengerCount: t.passengerCount,
        toStopSequence: t.toStop.sequence,
      })),
      dropOffs: activeTrip.dropOffs.map((d: any) => ({ count: d.count })),
      direction: activeTrip.direction,
      lastPassedSequence: activeTrip.lastPassedSequence,
      capacity: bus.capacity,
    });
    passengers = occ.passengers;
    overCapacity = occ.overCapacity;

    const next = getNextStop(stops, activeTrip.direction, activeTrip.lastPassedSequence);
    if (next) {
      nextStop = {
        id: next.id,
        name: next.name,
        sequence: next.sequence,
        lat: next.lat,
        lng: next.lng,
      };
      if (lat !== null && lng !== null) {
        const dist = distanceAlongRouteMeters(
          { lat, lng },
          stops,
          activeTrip.direction,
          activeTrip.lastPassedSequence,
          next.id
        );
        if (dist !== null) {
          etaSeconds = calculateEtaSeconds(dist, speedKmh);
        }
      }
    }

    if (activeTrip.lastPassedSequence !== null) {
      const curr = ordered.find((s: any) => s.sequence === activeTrip.lastPassedSequence);
      if (curr) {
        currentStop = {
          id: curr.id,
          name: curr.name,
          sequence: curr.sequence,
          lat: curr.lat,
          lng: curr.lng,
        };
      }
    } else if (ordered[0]) {
      currentStop = {
        id: ordered[0].id,
        name: ordered[0].name,
        sequence: ordered[0].sequence,
        lat: ordered[0].lat,
        lng: ordered[0].lng,
      };
    }
  }

  const lastSeenCandidates = [gpsDevice?.lastSeenAt, ticketDevice?.lastSeenAt, latestLoc?.recordedAt]
    .filter((d): d is Date => d instanceof Date)
    .sort((a, b) => b.getTime() - a.getTime());

  return {
    busId: bus.id,
    busNumber: bus.busNumber,
    status: bus.status,
    activeTripId: activeTrip?.id ?? null,
    routeId: activeTrip?.route?.id ?? null,
    routeNumber: activeTrip?.route?.routeNumber ?? null,
    routeName: activeTrip?.route?.name ?? null,
    routeColor: activeTrip?.route?.color ?? null,
    direction: activeTrip?.direction ?? null,
    lat,
    lng,
    speedKmh,
    heading: latestLoc?.heading ?? 0,
    passengers,
    capacity: bus.capacity,
    overCapacity,
    nextStop,
    currentStop,
    lastPassedSequence: activeTrip?.lastPassedSequence ?? null,
    etaSeconds,
    gpsOnline,
    ticketOnline,
    gpsFix,
    gpsIp: gpsDevice?.ipAddress ?? null,
    ticketIp: ticketDevice?.ipAddress ?? null,
    lastSeen: lastSeenCandidates[0] ? lastSeenCandidates[0].toISOString() : null,
    gpsLastSeen: gpsDevice?.lastSeenAt ? gpsDevice.lastSeenAt.toISOString() : null,
    ticketLastSeen: ticketDevice?.lastSeenAt ? ticketDevice.lastSeenAt.toISOString() : null,
    todayRevenue: todayStats.revenue,
    todayTickets: todayStats.tickets,
  };
}

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export async function getLiveBuses(busId?: string): Promise<LiveBusCard[]> {
  const now = new Date();
  const todayStart = startOfToday();

  const buses = await prisma.bus.findMany({
    where: busId ? { id: busId } : { status: "active" },
    orderBy: { busNumber: "asc" },
    include: {
      devices: true,
      locations: {
        orderBy: { recordedAt: "desc" },
        take: 1,
      },
      trips: {
        where: { status: "active" },
        orderBy: { startedAt: "desc" },
        take: 1,
        include: {
          route: {
            include: {
              stops: { orderBy: { sequence: "asc" } },
            },
          },
          tickets: {
            include: {
              toStop: { select: { sequence: true } },
            },
          },
          dropOffs: true,
        },
      },
    },
  });

  const ticketAgg = await prisma.ticket.groupBy({
    by: ["busId"],
    where: {
      issuedAt: { gte: todayStart },
      ...(busId ? { busId } : {}),
    },
    _sum: { fare: true },
    _count: { id: true },
  });

  const statsMap = new Map<string, { revenue: number; tickets: number }>();
  for (const row of ticketAgg) {
    statsMap.set(row.busId, {
      revenue: Number((row._sum.fare ?? 0).toFixed(2)),
      tickets: row._count.id,
    });
  }

  return buses.map((b) =>
    buildBusCard(b, now, statsMap.get(b.id) ?? { revenue: 0, tickets: 0 })
  );
}

export async function getLiveBusCard(busId: string): Promise<LiveBusCard | null> {
  const cards = await getLiveBuses(busId);
  return cards[0] ?? null;
}
