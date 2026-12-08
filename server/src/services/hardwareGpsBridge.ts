import { prisma } from "../db.js";
import { broadcastBusUpdate } from "../sockets/index.js";
import { detectPassedSequence } from "./geo.js";

interface Esp32GpsPayload {
  valid?: boolean;
  latitude?: number;
  longitude?: number;
  satellites?: number;
  speed?: number;
}

const HARDWARE_GPS_URL = process.env.HARDWARE_GPS_URL ?? "http://10.211.145.3/gps";
const HARDWARE_BUS_NUMBER = process.env.HARDWARE_GPS_BUS_NUMBER ?? "TN-37-KP-01";
const HARDWARE_GPS_IP = (() => {
  try {
    return new URL(HARDWARE_GPS_URL).hostname;
  } catch {
    return "10.211.145.3";
  }
})();

let polling = false;

async function pollHardwareGpsOnce() {
  if (polling) return;
  polling = true;

  try {
    const bus = await prisma.bus.findUnique({ where: { busNumber: HARDWARE_BUS_NUMBER } });
    if (!bus) return;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    let data: Esp32GpsPayload;

    try {
      const res = await fetch(HARDWARE_GPS_URL, { signal: controller.signal });
      if (!res.ok) return;
      data = (await res.json()) as Esp32GpsPayload;
    } finally {
      clearTimeout(timeout);
    }

    const now = new Date();
    const isValid =
      Boolean(data.valid) &&
      typeof data.latitude === "number" &&
      typeof data.longitude === "number" &&
      data.latitude >= -90 &&
      data.latitude <= 90 &&
      data.longitude >= -180 &&
      data.longitude <= 180;

    await prisma.device.upsert({
      where: { busId_type: { busId: bus.id, type: "gps" } },
      update: {
        ipAddress: HARDWARE_GPS_IP,
        lastSeenAt: now,
        gpsFix: isValid,
        ...(typeof data.satellites === "number" ? { signal: Math.round(data.satellites) } : {}),
      },
      create: {
        busId: bus.id,
        type: "gps",
        ipAddress: HARDWARE_GPS_IP,
        lastSeenAt: now,
        gpsFix: isValid,
        signal: typeof data.satellites === "number" ? Math.round(data.satellites) : null,
      },
    });

    if (!isValid) {
      await broadcastBusUpdate(bus.id);
      return;
    }

    const lat = data.latitude!;
    const lng = data.longitude!;
    const speedKmh = typeof data.speed === "number" && Number.isFinite(data.speed) ? Math.max(0, data.speed) : 0;

    await prisma.location.create({
      data: {
        busId: bus.id,
        lat,
        lng,
        speedKmh,
        heading: 0,
        fix: true,
        recordedAt: now,
      },
    });

    const activeTrip = await prisma.trip.findFirst({
      where: { busId: bus.id, status: "active" },
      include: { route: { include: { stops: true } } },
    });

    if (activeTrip) {
      const nextPassed = detectPassedSequence(
        { lat, lng },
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

    await broadcastBusUpdate(bus.id);
  } catch {
    // Device temporarily unreachable; deviceStatus will mark offline after 15s timeout
  } finally {
    polling = false;
  }
}

export function initHardwareGpsBridge() {
  console.log(
    `[Hardware GPS Bridge] Polling ${HARDWARE_GPS_URL} for bus ${HARDWARE_BUS_NUMBER} every 3s`
  );
  pollHardwareGpsOnce();
  const timer = setInterval(pollHardwareGpsOnce, 3000);
  timer.unref();
}
