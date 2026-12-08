import L from "leaflet";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface LocationPoint {
  id: string;
  lat: number;
  lng: number;
  speedKmh: number;
  recordedAt: string;
}

interface TripReplayMapProps {
  locations: LocationPoint[];
}

export function TripReplayMap({ locations }: TripReplayMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);

  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    setIndex(0);
    setPlaying(false);
  }, [locations]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { center: [13.05, 80.23], zoom: 12 });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      layerRef.current = null;
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;

    layer.clearLayers();
    markerRef.current = null;

    if (locations.length === 0) return;
    const latLngs: L.LatLngExpression[] = locations.map((l) => [l.lat, l.lng]);
    L.polyline(latLngs, { color: "#2563eb", weight: 4, opacity: 0.75 }).addTo(layer);

    const first = locations[0];
    markerRef.current = L.circleMarker([first.lat, first.lng], {
      radius: 9,
      color: "#ffffff",
      weight: 3,
      fillColor: "#ef4444",
      fillOpacity: 1,
    }).addTo(layer);

    map.fitBounds(L.latLngBounds(latLngs), { padding: [30, 30] });
  }, [locations]);

  useEffect(() => {
    if (!playing || locations.length <= 1) return;
    const timer = setInterval(() => {
      setIndex((prev) => {
        if (prev + 1 >= locations.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 350);
    return () => clearInterval(timer);
  }, [playing, locations.length]);

  useEffect(() => {
    const pt = locations[index];
    if (pt && markerRef.current) {
      markerRef.current.setLatLng([pt.lat, pt.lng]);
    }
  }, [index, locations]);

  const current = locations[index];

  return (
    <div className="space-y-3">
      <div
        ref={containerRef}
        className="w-full h-72 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700"
      />
      {locations.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {playing ? "Pause" : "Replay"}
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setIndex(0);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0, locations.length - 1)}
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
            aria-label="Trip replay timeline"
            className="flex-1 min-w-[140px]"
          />
          {current && (
            <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
              {new Date(current.recordedAt).toLocaleTimeString()} · {current.speedKmh.toFixed(1)} km/h
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs text-slate-500">No GPS points recorded for this date.</p>
      )}
    </div>
  );
}
