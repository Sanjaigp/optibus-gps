import { describe, expect, it } from "vitest";
import { calculateOccupancy } from "../services/occupancy.js";

describe("calculateOccupancy", () => {
  it("sums tickets whose destination has not been passed in outbound direction", () => {
    const res = calculateOccupancy({
      tickets: [
        { passengerCount: 2, toStopSequence: 3 },
        { passengerCount: 3, toStopSequence: 5 },
        { passengerCount: 4, toStopSequence: 2 }, // already reached/passed at seq 3
      ],
      dropOffs: [],
      direction: "outbound",
      lastPassedSequence: 3,
      capacity: 50,
    });

    // Only toStopSequence > 3 (i.e. seq 5) remains on board
    expect(res.passengers).toBe(3);
    expect(res.overCapacity).toBe(false);
  });

  it("handles inbound direction properly (descending sequence)", () => {
    const res = calculateOccupancy({
      tickets: [
        { passengerCount: 5, toStopSequence: 2 }, // still ahead (2 < 5)
        { passengerCount: 2, toStopSequence: 6 }, // already passed (6 > 5)
      ],
      dropOffs: [],
      direction: "inbound",
      lastPassedSequence: 5,
      capacity: 50,
    });

    expect(res.passengers).toBe(5);
  });

  it("subtracts drop-off corrections and never drops below 0", () => {
    const res = calculateOccupancy({
      tickets: [{ passengerCount: 4, toStopSequence: 6 }],
      dropOffs: [{ count: 10 }],
      direction: "outbound",
      lastPassedSequence: 1,
      capacity: 50,
    });

    expect(res.passengers).toBe(0);
    expect(res.overCapacity).toBe(false);
  });

  it("flags overCapacity when passengers exceed bus capacity", () => {
    const res = calculateOccupancy({
      tickets: [{ passengerCount: 54, toStopSequence: 8 }],
      dropOffs: [{ count: 2 }],
      direction: "outbound",
      lastPassedSequence: null,
      capacity: 50,
    });

    expect(res.passengers).toBe(52);
    expect(res.overCapacity).toBe(true);
  });
});
