import { describe, expect, it } from "vitest";
import { isDeviceOnline } from "../services/deviceStatus.js";

describe("isDeviceOnline", () => {
  const now = new Date("2026-12-04T12:00:00.000Z");

  it("marks GPS device online within 15 seconds and offline after 15 seconds", () => {
    expect(isDeviceOnline("gps", new Date("2026-12-04T11:59:50.000Z"), now)).toBe(true);
    expect(isDeviceOnline("gps", new Date("2026-12-04T11:59:45.000Z"), now)).toBe(true);
    expect(isDeviceOnline("gps", new Date("2026-12-04T11:59:44.000Z"), now)).toBe(false);
  });

  it("marks ticket machine online within 120 seconds and offline after 120 seconds", () => {
    expect(isDeviceOnline("ticket", new Date("2026-12-04T11:58:05.000Z"), now)).toBe(true);
    expect(isDeviceOnline("ticket", new Date("2026-12-04T11:58:00.000Z"), now)).toBe(true);
    expect(isDeviceOnline("ticket", new Date("2026-12-04T11:57:59.000Z"), now)).toBe(false);
  });

  it("marks missing lastSeenAt as offline", () => {
    expect(isDeviceOnline("gps", null, now)).toBe(false);
    expect(isDeviceOnline("ticket", undefined, now)).toBe(false);
  });
});
