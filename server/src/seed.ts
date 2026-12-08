import bcrypt from "bcryptjs";
import "./config/env.js";
import { prisma } from "./db.js";

const SEED_ROUTES = [
  {
    routeNumber: "21G",
    name: "Broadway - Tambaram",
    color: "#2563eb",
    baseFare: 10,
    perStopFare: 5,
    stops: [
      { sequence: 1, name: "Broadway Bus Terminus", lat: 13.0891, lng: 80.2836 },
      { sequence: 2, name: "Chennai Central", lat: 13.0827, lng: 80.2755 },
      { sequence: 3, name: "LIC Anna Salai", lat: 13.0672, lng: 80.264 },
      { sequence: 4, name: "Teynampet", lat: 13.043, lng: 80.2504 },
      { sequence: 5, name: "Saidapet", lat: 13.0213, lng: 80.2231 },
      { sequence: 6, name: "Guindy", lat: 13.0067, lng: 80.2206 },
      { sequence: 7, name: "Chromepet", lat: 12.9516, lng: 80.1462 },
      { sequence: 8, name: "Tambaram", lat: 12.9249, lng: 80.1 },
    ],
  },
  {
    routeNumber: "27B",
    name: "CMBT Koyambedu - Anna Square",
    color: "#059669",
    baseFare: 10,
    perStopFare: 4,
    stops: [
      { sequence: 1, name: "CMBT Koyambedu", lat: 13.0694, lng: 80.2055 },
      { sequence: 2, name: "Arumbakkam", lat: 13.0725, lng: 80.2141 },
      { sequence: 3, name: "Aminjikarai", lat: 13.0736, lng: 80.2248 },
      { sequence: 4, name: "Kilpauk Medical College", lat: 13.0785, lng: 80.2428 },
      { sequence: 5, name: "Egmore Station", lat: 13.0732, lng: 80.2609 },
      { sequence: 6, name: "Chintadripet", lat: 13.0715, lng: 80.2719 },
      { sequence: 7, name: "Chepauk Stadium", lat: 13.0628, lng: 80.2793 },
      { sequence: 8, name: "Anna Square (Marina)", lat: 13.0619, lng: 80.2852 },
    ],
  },
  {
    routeNumber: "KPR-CBE",
    name: "KPR College - Coimbatore",
    color: "#ea580c",
    baseFare: 15,
    perStopFare: 5,
    stops: [
      { sequence: 1, name: "KPR College (Arasur)", lat: 11.07714, lng: 77.142783 },
      { sequence: 2, name: "Neelambur", lat: 11.059, lng: 77.0838 },
      { sequence: 3, name: "Chinniyampalayam", lat: 11.0551, lng: 77.0655 },
      { sequence: 4, name: "SITRA (Airport)", lat: 11.0284, lng: 77.0273 },
      { sequence: 5, name: "Hopes College", lat: 11.0258, lng: 77.0166 },
      { sequence: 6, name: "Peelamedu (PSG Tech)", lat: 11.0278, lng: 76.9986 },
      { sequence: 7, name: "Lakshmi Mills", lat: 11.0126, lng: 76.9881 },
      { sequence: 8, name: "Gandhipuram (Coimbatore)", lat: 11.0168, lng: 76.9558 },
    ],
  },
];

const SEED_BUSES = [
  { busNumber: "TN-09-1234", apiKey: "optibus-key-1234", capacity: 50, conductorName: "Murugan K", pin: "1234" },
  { busNumber: "TN-01-2102", apiKey: "optibus-key-2102", capacity: 50, conductorName: "Selvam R", pin: "1234" },
  { busNumber: "TN-01-2103", apiKey: "optibus-key-2103", capacity: 45, conductorName: "Kavitha S", pin: "1234" },
  { busNumber: "TN-09-2701", apiKey: "optibus-key-2701", capacity: 50, conductorName: "Arjun V", pin: "1234" },
  { busNumber: "TN-09-2702", apiKey: "optibus-key-2702", capacity: 55, conductorName: "Priya D", pin: "1234" },
  { busNumber: "TN-37-KP-01", apiKey: "optibus-key-kpr1", capacity: 50, conductorName: "Karthik M", pin: "1234" },
];

async function main() {
  console.log("[Seed] Seeding OptiBus database...");

  const adminPasswordHash = await bcrypt.hash("Admin@1234", 10);
  await prisma.admin.upsert({
    where: { email: "admin@optibus.gov" },
    update: { name: "Transport Controller", passwordHash: adminPasswordHash },
    create: {
      email: "admin@optibus.gov",
      name: "Transport Controller",
      passwordHash: adminPasswordHash,
    },
  });

  for (const r of SEED_ROUTES) {
    const route = await prisma.route.upsert({
      where: { routeNumber: r.routeNumber },
      update: { name: r.name, color: r.color },
      create: {
        routeNumber: r.routeNumber,
        name: r.name,
        color: r.color,
      },
    });

    await prisma.fareRule.upsert({
      where: { routeId: route.id },
      update: { baseFare: r.baseFare, perStopFare: r.perStopFare },
      create: {
        routeId: route.id,
        baseFare: r.baseFare,
        perStopFare: r.perStopFare,
      },
    });

    for (const s of r.stops) {
      await prisma.stop.upsert({
        where: { routeId_sequence: { routeId: route.id, sequence: s.sequence } },
        update: { name: s.name, lat: s.lat, lng: s.lng },
        create: {
          routeId: route.id,
          sequence: s.sequence,
          name: s.name,
          lat: s.lat,
          lng: s.lng,
        },
      });
    }
  }

  for (const b of SEED_BUSES) {
    const apiKeyHash = await bcrypt.hash(b.apiKey, 10);
    const bus = await prisma.bus.upsert({
      where: { busNumber: b.busNumber },
      update: { apiKeyHash, capacity: b.capacity, status: "active" },
      create: {
        busNumber: b.busNumber,
        apiKeyHash,
        capacity: b.capacity,
        status: "active",
      },
    });

    const existingConductor = await prisma.conductor.findFirst({
      where: { busId: bus.id },
    });
    const pinHash = await bcrypt.hash(b.pin, 10);
    if (!existingConductor) {
      await prisma.conductor.create({
        data: {
          name: b.conductorName,
          pinHash,
          busId: bus.id,
        },
      });
    } else {
      await prisma.conductor.update({
        where: { id: existingConductor.id },
        data: { name: b.conductorName, pinHash },
      });
    }
  }

  // Ensure the KPR College - Coimbatore bus has an active trip & initial GPS device record
  const kprBus = await prisma.bus.findUnique({ where: { busNumber: "TN-37-KP-01" } });
  const kprRoute = await prisma.route.findUnique({ where: { routeNumber: "KPR-CBE" } });
  if (kprBus && kprRoute) {
    const activeKprTrip = await prisma.trip.findFirst({
      where: { busId: kprBus.id, status: "active" },
    });
    if (!activeKprTrip) {
      await prisma.trip.create({
        data: {
          busId: kprBus.id,
          routeId: kprRoute.id,
          direction: "outbound",
          status: "active",
        },
      });
    }
    await prisma.device.upsert({
      where: { busId_type: { busId: kprBus.id, type: "gps" } },
      update: { ipAddress: "10.211.145.3" },
      create: {
        busId: kprBus.id,
        type: "gps",
        ipAddress: "10.211.145.3",
        lastSeenAt: new Date(),
        gpsFix: true,
      },
    });
  }

  console.log("[Seed] Complete.");
  console.log("  Admin: admin@optibus.gov / Admin@1234");
  console.log("  Conductor demo logins (PIN 1234): TN-09-1234, TN-01-2102, TN-01-2103, TN-09-2701, TN-09-2702, TN-37-KP-01");
}

main()
  .catch((err) => {
    console.error("[Seed Error]", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
