export const GPS_ONLINE_TIMEOUT_MS = 15_000;
export const TICKET_ONLINE_TIMEOUT_MS = 120_000;

export type DeviceType = "gps" | "ticket";

export function isDeviceOnline(
  type: DeviceType,
  lastSeenAt: Date | null | undefined,
  now: Date = new Date()
): boolean {
  if (!lastSeenAt) return false;
  const elapsedMs = now.getTime() - lastSeenAt.getTime();
  if (elapsedMs < 0) return true;
  const timeoutMs = type === "gps" ? GPS_ONLINE_TIMEOUT_MS : TICKET_ONLINE_TIMEOUT_MS;
  return elapsedMs <= timeoutMs;
}
