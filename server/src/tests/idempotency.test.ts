import { beforeEach, describe, expect, it, vi } from "vitest";

const store = {
  tickets: new Map<string, any>(),
  trips: new Map<string, any>([["trip-1", { id: "trip-1", busId: "bus-1", status: "active" }]]),
};

vi.mock("../db.js", () => ({
  prisma: {
    ticket: {
      findUnique: vi.fn(async ({ where }: any) => store.tickets.get(where.clientId) ?? null),
      create: vi.fn(async ({ data }: any) => {
        if (store.tickets.has(data.clientId)) {
          const err: any = new Error("Unique violation");
          err.code = "P2002";
          throw err;
        }
        const created = { id: `tk-${store.tickets.size + 1}`, ...data };
        store.tickets.set(data.clientId, created);
        return created;
      }),
    },
    trip: {
      findUnique: vi.fn(async ({ where }: any) => store.trips.get(where.id) ?? null),
    },
  },
}));

import { issueTicketIdempotent } from "../services/ticketService.js";

describe("issueTicketIdempotent", () => {
  beforeEach(() => {
    store.tickets.clear();
  });

  it("prevents duplicate tickets for the same clientId and zeroes pass fare", async () => {
    const clientId = "11111111-1111-4111-8111-111111111111";

    const first = await issueTicketIdempotent({
      tripId: "trip-1",
      busId: "bus-1",
      fromStopId: "s1",
      toStopId: "s3",
      passengerCount: 2,
      fare: 30,
      isPass: true,
      clientId,
    });

    expect(first.duplicate).toBe(false);
    expect(first.ticket.fare).toBe(0);
    expect(store.tickets.size).toBe(1);

    const retry = await issueTicketIdempotent({
      tripId: "trip-1",
      busId: "bus-1",
      fromStopId: "s1",
      toStopId: "s3",
      passengerCount: 2,
      fare: 30,
      isPass: true,
      clientId,
    });

    expect(retry.duplicate).toBe(true);
    expect(retry.ticket.id).toBe(first.ticket.id);
    expect(store.tickets.size).toBe(1);
  });
});
