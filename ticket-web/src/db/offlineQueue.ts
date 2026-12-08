import { openDB } from "idb";

export interface QueuedTicket {
  clientId: string;
  tripId: string;
  fromStopId: string;
  toStopId: string;
  passengerCount: number;
  fare: number;
  isPass: boolean;
  issuedAt: string;
  fromStopName: string;
  toStopName: string;
}

export interface QueuedDropOff {
  id?: number;
  tripId: string;
  count: number;
  stopId?: string | null;
  createdAt: string;
}

const DB_NAME = "optibus-etm-db";
const DB_VERSION = 1;

function getDb() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("tickets")) {
        db.createObjectStore("tickets", { keyPath: "clientId" });
      }
      if (!db.objectStoreNames.contains("dropoffs")) {
        db.createObjectStore("dropoffs", { keyPath: "id", autoIncrement: true });
      }
    },
  });
}

export async function enqueueTicket(ticket: QueuedTicket): Promise<void> {
  const db = await getDb();
  await db.put("tickets", ticket);
}

export async function getQueuedTickets(): Promise<QueuedTicket[]> {
  const db = await getDb();
  return db.getAll("tickets");
}

export async function removeQueuedTickets(clientIds: string[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("tickets", "readwrite");
  for (const id of clientIds) {
    await tx.store.delete(id);
  }
  await tx.done;
}

export async function enqueueDropOff(dropOff: Omit<QueuedDropOff, "id">): Promise<void> {
  const db = await getDb();
  await db.add("dropoffs", dropOff);
}

export async function getQueuedDropOffs(): Promise<QueuedDropOff[]> {
  const db = await getDb();
  return db.getAll("dropoffs");
}

export async function removeQueuedDropOff(id: number): Promise<void> {
  const db = await getDb();
  await db.delete("dropoffs", id);
}
