import { describe, expect, it } from "vitest";
import { calculateEtaSeconds } from "../services/eta.js";
import { detectPassedSequence, distanceAlongRouteMeters, haversineMeters } from "../services/geo.js";

describe("ETA and Geo services", () => {
  it("floors speed at 15 km/h when bus is stopped or very slow", () => {
    // 1.5 km at min 15 km/h = 0.1 hours = 360 seconds
    expect(calculateEtaSeconds(1500, 0)).toBe(360);
    expect(calculateEtaSeconds(1500, 8)).toBe(360);
  });

  it("uses actual speed when above 15 km/h", () => {
    // 1.5 km at 30 km/h = 0.05 hours = 180 seconds
    expect(calculateEtaSeconds(1500, 30)).toBe(180);
  });

  it("detects a stop as reached when within 60 m", () => {
    const stops = [
      { id: "s1", name: "Stop 1", sequence: 1, lat: 13.0891, lng: 80.2836 },
      { id: "s2", name: "Stop 2", sequence: 2, lat: 13.0827, lng: 80.2755 },
    ];
    // ~20 meters from Stop 2
    const seq = detectPassedSequence({ lat: 13.08285, lng: 80.2755 }, stops, "outbound", 1);
    expect(seq).toBe(2);
  });

  it("computes route distance across multiple upcoming stops", () => {
    const stops = [
      { id: "s1", name: "Stop 1", sequence: 1, lat: 13.0891, lng: 80.2836 },
      { id: "s2", name: "Stop 2", sequence: 2, lat: 13.0827, lng: 80.2755 },
      { id: "s3", name: "Stop 3", sequence: 3, lat: 13.0672, lng: 80.264 },
    ];
    const busPos = { lat: 13.0891, lng: 80.2836 };
    const dist = distanceAlongRouteMeters(busPos, stops, "outbound", 1, "s3");
    const expected = haversineMeters(busPos, stops[1]) + haversineMeters(stops[1], stops[2]);
    expect(dist).toBeCloseTo(expected, 2);
  });
});
