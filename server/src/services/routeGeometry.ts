interface StopPoint {
  sequence: number;
  lat: number;
  lng: number;
}

interface CacheEntry {
  signature: string;
  path: [number, number][];
  retryAfterMs?: number;
}

const routeGeometryCache = new Map<string, CacheEntry>();

function buildSignature(stops: StopPoint[]): string {
  return stops
    .map((s) => `${s.sequence}:${s.lat.toFixed(5)},${s.lng.toFixed(5)}`)
    .join("|");
}

export async function getRoadPathForStops(
  routeId: string,
  stops: StopPoint[]
): Promise<[number, number][]> {
  const sorted = [...stops].sort((a, b) => a.sequence - b.sequence);
  const fallback: [number, number][] = sorted.map((s) => [s.lat, s.lng]);
  if (sorted.length < 2) return fallback;

  const signature = buildSignature(sorted);
  const cached = routeGeometryCache.get(routeId);
  if (cached && cached.signature === signature) {
    if (!cached.retryAfterMs || Date.now() < cached.retryAfterMs) {
      return cached.path;
    }
  }

  const coordsParam = sorted.map((s) => `${s.lng},${s.lat}`).join(";");
  const url = `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=full&geometries=geojson`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
    const data = (await res.json()) as {
      code?: string;
      routes?: { geometry?: { coordinates?: [number, number][] } }[];
    };

    const rawCoords = data.routes?.[0]?.geometry?.coordinates;
    if (data.code !== "Ok" || !rawCoords || rawCoords.length < 2) {
      throw new Error("OSRM returned empty geometry");
    }

    // OSRM returns [lng, lat]; Leaflet expects [lat, lng]
    const roadPath: [number, number][] = rawCoords.map(([lng, lat]) => [lat, lng]);
    routeGeometryCache.set(routeId, { signature, path: roadPath });
    return roadPath;
  } catch {
    // Cache fallback briefly (30s) so we don't hammer OSRM if offline
    routeGeometryCache.set(routeId, {
      signature,
      path: fallback,
      retryAfterMs: Date.now() + 30_000,
    });
    return fallback;
  }
}
