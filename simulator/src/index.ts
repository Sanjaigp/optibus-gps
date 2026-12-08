import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const SERVER_URL = process.env.OPTIBUS_SERVER_URL ?? "http://localhost:4000";

interface Stop {
  id: string;
  name: string;
  sequence: number;
  lat: number;
  lng: number;
}

interface Route {
  id: string;
  routeNumber: string;
  name: string;
  fareRule: { baseFare: number; perStopFare: number } | null;
  stops: Stop[];
  roadPath?: [number, number][];
}

interface SimBusConfig {
  busNumber: string;
  apiKey: string;
  pin: string;
  routeNumber: string;
  direction: "outbound" | "inbound";
  initialStopIdx: number;
  speedBias: number;
}

interface SimBusState extends SimBusConfig {
  token: string;
  tripId: string;
  route: Route;
  orderedStops: Stop[];
  segmentPaths: [number, number][][];
  segmentIndex: number;
  segmentDistMeters: number;
  dwellTicks: number;
  lat: number;
  lng: number;
  heading: number;
  speedKmh: number;
}

const FLEET_CONFIG: SimBusConfig[] = [
  { busNumber: "TN-09-1234", apiKey: "optibus-key-1234", pin: "1234", routeNumber: "21G", direction: "outbound", initialStopIdx: 0, speedBias: 64 },
  { busNumber: "TN-01-2102", apiKey: "optibus-key-2102", pin: "1234", routeNumber: "21G", direction: "outbound", initialStopIdx: 3, speedBias: 42 },
  { busNumber: "TN-01-2103", apiKey: "optibus-key-2103", pin: "1234", routeNumber: "21G", direction: "inbound", initialStopIdx: 1, speedBias: 48 },
  { busNumber: "TN-09-2701", apiKey: "optibus-key-2701", pin: "1234", routeNumber: "27B", direction: "outbound", initialStopIdx: 0, speedBias: 38 },
  { busNumber: "TN-09-2702", apiKey: "optibus-key-2702", pin: "1234", routeNumber: "27B", direction: "inbound", initialStopIdx: 2, speedBias: 62 },
];

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function bearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function getOrderedStops(stops: Stop[], direction: "outbound" | "inbound"): Stop[] {
  const sorted = [...stops].sort((a, b) => a.sequence - b.sequence);
  return direction === "inbound" ? sorted.reverse() : sorted;
}

function buildSegmentPaths(
  orderedStops: Stop[],
  roadPath: [number, number][] | undefined,
  direction: "outbound" | "inbound"
): [number, number][][] {
  if (!roadPath || roadPath.length < 2) {
    return orderedStops.slice(0, -1).map((s, i) => [
      [s.lat, s.lng],
      [orderedStops[i + 1].lat, orderedStops[i + 1].lng],
    ]);
  }

  const oriented = direction === "inbound" ? [...roadPath].reverse() : roadPath;
  const stopIndices: number[] = [];
  let cursor = 0;

  for (const stop of orderedStops) {
    let bestIdx = cursor;
    let bestDist = Infinity;
    for (let i = cursor; i < oriented.length; i++) {
      const d = haversineMeters(stop.lat, stop.lng, oriented[i][0], oriented[i][1]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    stopIndices.push(bestIdx);
    cursor = bestIdx;
  }

  const segments: [number, number][][] = [];
  for (let i = 0; i < orderedStops.length - 1; i++) {
    const startIdx = stopIndices[i];
    const endIdx = stopIndices[i + 1];
    const slice = oriented.slice(startIdx, Math.max(startIdx + 1, endIdx + 1));
    segments.push([
      [orderedStops[i].lat, orderedStops[i].lng],
      ...slice,
      [orderedStops[i + 1].lat, orderedStops[i + 1].lng],
    ]);
  }
  return segments;
}

function interpolateAlongPolyline(
  pts: [number, number][],
  distMeters: number
): { lat: number; lng: number; heading: number; done: boolean } {
  let remaining = distMeters;
  for (let i = 0; i < pts.length - 1; i++) {
    const [lat1, lng1] = pts[i];
    const [lat2, lng2] = pts[i + 1];
    const len = haversineMeters(lat1, lng1, lat2, lng2);
    if (len <= 0.1) continue;
    if (remaining <= len) {
      const t = remaining / len;
      return {
        lat: lat1 + (lat2 - lat1) * t,
        lng: lng1 + (lng2 - lng1) * t,
        heading: Number(bearingDeg(lat1, lng1, lat2, lng2).toFixed(1)),
        done: false,
      };
    }
    remaining -= len;
  }
  const last = pts[pts.length - 1];
  const prev = pts[Math.max(0, pts.length - 2)];
  return {
    lat: last[0],
    lng: last[1],
    heading: Number(bearingDeg(prev[0], prev[1], last[0], last[1]).toFixed(1)),
    done: true,
  };
}

async function fetchJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(`${url} -> ${res.status}: ${data.error ?? "request failed"}`);
    err.status = res.status;
    throw err;
  }
  return data as T;
}

async function authFetchJson<T>(
  bus: { busNumber: string; pin: string; token: string },
  url: string,
  options: RequestInit = {}
): Promise<T> {
  try {
    return await fetchJson<T>(url, {
      ...options,
      headers: {
        ...(options.headers ?? {}),
        Authorization: `Bearer ${bus.token}`,
      },
    });
  } catch (err: any) {
    if (err?.status === 401) {
      const auth = await fetchJson<{ token: string }>(`${SERVER_URL}/api/auth/login`, {
        method: "POST",
        body: JSON.stringify({ busNumber: bus.busNumber, pin: bus.pin }),
      });
      bus.token = auth.token;
      return await fetchJson<T>(url, {
        ...options,
        headers: {
          ...(options.headers ?? {}),
          Authorization: `Bearer ${bus.token}`,
        },
      });
    }
    throw err;
  }
}

async function waitForServer(): Promise<Route[]> {
  for (let attempt = 1; attempt <= 20; attempt++) {
    try {
      const res = await fetchJson<{ routes: Route[] }>(`${SERVER_URL}/api/routes`);
      if (res.routes.length > 0) return res.routes;
    } catch {
      console.log(`[Simulator] Waiting for OptiBus server at ${SERVER_URL} (attempt ${attempt})...`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Could not connect to OptiBus server at ${SERVER_URL}`);
}

async function issueBoardingTickets(bus: SimBusState, stopIdx: number) {
  if (stopIdx >= bus.orderedStops.length - 1) return;
  const ticketBatch = 1 + Math.floor(Math.random() * 2);
  const fromStop = bus.orderedStops[stopIdx];

  for (let i = 0; i < ticketBatch; i++) {
    const remaining = bus.orderedStops.length - 1 - stopIdx;
    const offset = 1 + Math.floor(Math.random() * remaining);
    const toStop = bus.orderedStops[stopIdx + offset];
    const pax = 1 + Math.floor(Math.random() * 3);
    const isPass = Math.random() < 0.15;
    const base = bus.route.fareRule?.baseFare ?? 10;
    const perStop = bus.route.fareRule?.perStopFare ?? 5;
    const fare = isPass ? 0 : (base + Math.max(0, offset - 1) * perStop) * pax;

    await authFetchJson(bus, `${SERVER_URL}/api/tickets`, {
      method: "POST",
      body: JSON.stringify({
        tripId: bus.tripId,
        fromStopId: fromStop.id,
        toStopId: toStop.id,
        passengerCount: pax,
        fare,
        isPass,
        clientId: crypto.randomUUID(),
      }),
    });
  }
}

async function startSimulator() {
  const routes = await waitForServer();
  const routeByNumber = new Map(routes.map((r) => [r.routeNumber, r]));

  const fleet: SimBusState[] = [];

  for (const cfg of FLEET_CONFIG) {
    const route = routeByNumber.get(cfg.routeNumber);
    if (!route || route.stops.length < 2) {
      throw new Error(`Seeded route ${cfg.routeNumber} not found. Run npm run db:setup first.`);
    }

    const auth = await fetchJson<{ token: string }>(`${SERVER_URL}/api/auth/login`, {
      method: "POST",
      body: JSON.stringify({ busNumber: cfg.busNumber, pin: cfg.pin }),
    });

    const tripRes = await fetchJson<{ trip: { id: string } }>(
      `${SERVER_URL}/api/trips/start`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.token}` },
        body: JSON.stringify({ routeId: route.id, direction: cfg.direction }),
      }
    );

    const orderedStops = getOrderedStops(route.stops, cfg.direction);
    const segmentPaths = buildSegmentPaths(orderedStops, route.roadPath, cfg.direction);
    const startIdx = Math.min(cfg.initialStopIdx, orderedStops.length - 2);
    const startStop = orderedStops[startIdx];

    const state: SimBusState = {
      ...cfg,
      token: auth.token,
      tripId: tripRes.trip.id,
      route,
      orderedStops,
      segmentPaths,
      segmentIndex: startIdx,
      segmentDistMeters: 0,
      dwellTicks: 1,
      lat: startStop.lat,
      lng: startStop.lng,
      heading: 0,
      speedKmh: 0,
    };

    await issueBoardingTickets(state, startIdx);
    fleet.push(state);
    console.log(
      `[Simulator] Bus ${cfg.busNumber} started on Route ${cfg.routeNumber} (${cfg.direction})`
    );
  }

  const TICK_SECONDS = 2.5;

  setInterval(async () => {
    for (const bus of fleet) {
      try {
        if (bus.dwellTicks > 0) {
          bus.dwellTicks -= 1;
          bus.speedKmh = 0;
        } else {
          const jitter = (Math.random() - 0.45) * 14;
          bus.speedKmh = Number(
            Math.max(20, Math.min(65, bus.speedBias + jitter)).toFixed(1)
          );

          const stepMeters = ((bus.speedKmh * 1000) / 3600) * TICK_SECONDS * 2.4;
          bus.segmentDistMeters += stepMeters;

          const segPts = bus.segmentPaths[bus.segmentIndex];
          if (!segPts || segPts.length < 2) {
            bus.segmentIndex = 0;
            bus.segmentDistMeters = 0;
            continue;
          }
          const pos = interpolateAlongPolyline(segPts, bus.segmentDistMeters);
          bus.lat = pos.lat;
          bus.lng = pos.lng;
          bus.heading = pos.heading;

          if (pos.done) {
            bus.segmentDistMeters = 0;
            bus.dwellTicks = 2;
            bus.speedKmh = 0;

            if (bus.segmentIndex + 1 >= bus.orderedStops.length - 1) {
              // Turn around at terminal stop
              await authFetchJson(bus, `${SERVER_URL}/api/trips/end`, {
                method: "POST",
              });
              bus.direction = bus.direction === "outbound" ? "inbound" : "outbound";
              bus.orderedStops = getOrderedStops(bus.route.stops, bus.direction);
              bus.segmentPaths = buildSegmentPaths(bus.orderedStops, bus.route.roadPath, bus.direction);
              bus.segmentIndex = 0;

              const nextTrip = await authFetchJson<{ trip: { id: string } }>(
                bus,
                `${SERVER_URL}/api/trips/start`,
                {
                  method: "POST",
                  body: JSON.stringify({ routeId: bus.route.id, direction: bus.direction }),
                }
              );
              bus.tripId = nextTrip.trip.id;
              await issueBoardingTickets(bus, 0);
            } else {
              bus.segmentIndex += 1;
              await issueBoardingTickets(bus, bus.segmentIndex);
            }
          }
        }

        await fetchJson(`${SERVER_URL}/api/gps`, {
          method: "POST",
          headers: { "x-api-key": bus.apiKey },
          body: JSON.stringify({
            busNumber: bus.busNumber,
            lat: Number(bus.lat.toFixed(6)),
            lng: Number(bus.lng.toFixed(6)),
            speedKmh: bus.speedKmh,
            heading: bus.heading,
            fix: true,
          }),
        });
      } catch (err) {
        console.error(`[Simulator] Error updating ${bus.busNumber}:`, err instanceof Error ? err.message : err);
      }
    }
  }, TICK_SECONDS * 1000);
}

startSimulator().catch((err) => {
  console.error("[Simulator Fatal]", err);
  process.exit(1);
});
