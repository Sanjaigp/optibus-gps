export const MIN_ETA_SPEED_KMH = 15;

export function calculateEtaSeconds(distanceMeters: number, speedKmh: number): number {
  if (distanceMeters <= 0) return 0;
  const effectiveSpeedKmh = Math.max(speedKmh, MIN_ETA_SPEED_KMH);
  const distanceKm = distanceMeters / 1000;
  return Math.round((distanceKm / effectiveSpeedKmh) * 3600);
}
