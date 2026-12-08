import L from "leaflet";
import { useEffect, useRef } from "react";
import type { LiveBusCard, RouteInfo } from "../types";

interface LiveMapProps {
  buses: LiveBusCard[];
  routes: RouteInfo[];
  selectedBusId: string | null;
  selectedRouteId: string;
  onSelectBus: (busId: string) => void;
  focusTrigger: number;
}

interface AnimatedMarkerState {
  marker: L.Marker;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  startTime: number;
  duration: number;
}

function buildBusIcon(bus: LiveBusCard, isSelected: boolean): L.DivIcon {
  const color = bus.routeColor ?? "#475569";
  const isOverSpeed = bus.speedKmh > 60;
  const offline = !bus.gpsOnline;
  const borderColor = isOverSpeed
    ? "#ef4444"
    : isSelected
      ? "#0f172a"
      : "#ffffff";
  const ring = isSelected ? "box-shadow: 0 0 0 4px rgba(37,99,235,0.45);" : "box-shadow: 0 4px 12px rgba(15,23,42,0.32);";

  return L.divIcon({
    className: "optibus-marker-wrapper",
    iconSize: [74, 42],
    iconAnchor: [37, 21],
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;opacity:${offline ? "0.62" : "1"};">
        <div style="
          background:${color};
          color:#fff;
          border:2.5px solid ${borderColor};
          border-radius:9999px;
          padding:3px 9px;
          font-size:11px;
          font-weight:700;
          white-space:nowrap;
          display:flex;
          align-items:center;
          gap:5px;
          ${ring}
        ">
          <span>${bus.routeNumber ?? "IDLE"}</span>
          <span style="background:rgba(0,0,0,0.28);padding:1px 5px;border-radius:9999px;font-size:10px;">
            ${Math.round(bus.speedKmh)} km/h
          </span>
        </div>
        <div style="
          margin-top:2px;
          background:rgba(15,23,42,0.86);
          color:#f8fafc;
          font-size:10px;
          font-weight:600;
          padding:1px 6px;
          border-radius:6px;
          white-space:nowrap;
        ">
          ${bus.busNumber} · ${bus.passengers}/${bus.capacity}
        </div>
      </div>
    `,
  });
}

export function LiveMap({
  buses,
  routes,
  selectedBusId,
  selectedRouteId,
  onSelectBus,
  focusTrigger,
}: LiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const busLayerRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef<Map<string, AnimatedMarkerState>>(new Map());
  const rafRef = useRef<number | null>(null);
  const lastFittedRouteRef = useRef<string | null>(null);

  // Initialize map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [13.05, 80.23],
      zoom: 12,
      zoomControl: false,
    });

    L.control.zoom({ position: "bottomleft" }).addTo(map);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    busLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      markersRef.current.clear();
      routeLayerRef.current = null;
      busLayerRef.current = null;
      lastFittedRouteRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Draw routes and stops
  useEffect(() => {
    const layer = routeLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;

    layer.clearLayers();

    const visibleRoutes =
      selectedRouteId === "all"
        ? routes
        : routes.filter((r) => r.id === selectedRouteId);

    const boundsPoints: L.LatLngExpression[] = [];

    for (const route of visibleRoutes) {
      if (route.stops.length === 0) continue;
      const latLngs: L.LatLngExpression[] =
        route.roadPath && route.roadPath.length > 1
          ? route.roadPath
          : route.stops.map((s) => [s.lat, s.lng]);
      boundsPoints.push(...latLngs);

      L.polyline(latLngs, {
        color: route.color,
        weight: 4.5,
        opacity: 0.78,
      }).addTo(layer);

      for (const stop of route.stops) {
        L.circleMarker([stop.lat, stop.lng], {
          radius: 5.5,
          color: "#ffffff",
          weight: 2,
          fillColor: route.color,
          fillOpacity: 1,
        })
          .bindTooltip(`${route.routeNumber} #${stop.sequence}: ${stop.name}`, {
            direction: "top",
          })
          .addTo(layer);
      }
    }

    if (lastFittedRouteRef.current !== selectedRouteId && boundsPoints.length > 0) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [50, 50] });
      lastFittedRouteRef.current = selectedRouteId;
    }
  }, [routes, selectedRouteId]);

  // Update & smoothly animate bus markers
  useEffect(() => {
    const busLayer = busLayerRef.current;
    if (!busLayer) return;

    const visibleBusIds = new Set<string>();
    const now = performance.now();

    for (const bus of buses) {
      if (bus.lat === null || bus.lng === null) continue;
      visibleBusIds.add(bus.busId);

      const existing = markersRef.current.get(bus.busId);
      const icon = buildBusIcon(bus, bus.busId === selectedBusId);

      if (!existing) {
        const marker = L.marker([bus.lat, bus.lng], { icon, zIndexOffset: bus.busId === selectedBusId ? 1000 : 100 })
          .addTo(busLayer)
          .on("click", () => onSelectBus(bus.busId));

        markersRef.current.set(bus.busId, {
          marker,
          fromLat: bus.lat,
          fromLng: bus.lng,
          toLat: bus.lat,
          toLng: bus.lng,
          startTime: now,
          duration: 1200,
        });
      } else {
        const currLatLng = existing.marker.getLatLng();
        existing.fromLat = currLatLng.lat;
        existing.fromLng = currLatLng.lng;
        existing.toLat = bus.lat;
        existing.toLng = bus.lng;
        existing.startTime = now;
        existing.marker.setIcon(icon);
        existing.marker.setZIndexOffset(bus.busId === selectedBusId ? 1000 : 100);
      }
    }

    for (const [id, state] of markersRef.current.entries()) {
      if (!visibleBusIds.has(id)) {
        busLayer.removeLayer(state.marker);
        markersRef.current.delete(id);
      }
    }

    if (rafRef.current) cancelAnimationFrame(rafRef.current);

    const animate = (frameTime: number) => {
      let anyAnimating = false;
      for (const state of markersRef.current.values()) {
        const elapsed = frameTime - state.startTime;
        const progress = Math.min(1, elapsed / state.duration);
        if (progress < 1) anyAnimating = true;
        const eased = 1 - Math.pow(1 - progress, 2);
        const lat = state.fromLat + (state.toLat - state.fromLat) * eased;
        const lng = state.fromLng + (state.toLng - state.fromLng) * eased;
        state.marker.setLatLng([lat, lng]);
      }
      if (anyAnimating) {
        rafRef.current = requestAnimationFrame(animate);
      }
    };

    rafRef.current = requestAnimationFrame(animate);
  }, [buses, selectedBusId, onSelectBus]);

  // Center map when explicitly focused
  useEffect(() => {
    if (!focusTrigger || !selectedBusId || !mapRef.current) return;
    const bus = buses.find((b) => b.busId === selectedBusId);
    if (bus && bus.lat !== null && bus.lng !== null) {
      mapRef.current.setView([bus.lat, bus.lng], 14, { animate: true });
    }
  }, [focusTrigger, selectedBusId, buses]);

  return <div ref={containerRef} className="w-full h-full" aria-label="Live bus map" />;
}
