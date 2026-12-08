import { Bus, Clock, MapPin, Navigation, RefreshCw, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../api";
import type { ApproachingBus, LiveBusCard, RouteInfo } from "../types";
import { formatDistance, formatEta } from "../utils/format";

interface PassengerViewProps {
  routes: RouteInfo[];
  liveBuses: LiveBusCard[];
  onTrackBus: (busId: string) => void;
}

export function PassengerView({ routes, liveBuses, onTrackBus }: PassengerViewProps) {
  const [routeId, setRouteId] = useState("");
  const [stopId, setStopId] = useState("");
  const [approaching, setApproaching] = useState<ApproachingBus[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!routeId && routes.length > 0) {
      setRouteId(routes[0].id);
      if (routes[0].stops.length > 1) {
        setStopId(routes[0].stops[Math.min(3, routes[0].stops.length - 1)].id);
      } else if (routes[0].stops[0]) {
        setStopId(routes[0].stops[0].id);
      }
    }
  }, [routes, routeId]);

  const selectedRoute = routes.find((r) => r.id === routeId);

  const fetchApproaching = useCallback(async () => {
    if (!routeId || !stopId) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ buses: ApproachingBus[] }>(
        `/api/buses/approaching?routeId=${encodeURIComponent(routeId)}&stopId=${encodeURIComponent(stopId)}`
      );
      setApproaching(res.buses);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch approaching buses");
    } finally {
      setLoading(false);
    }
  }, [routeId, stopId]);

  useEffect(() => {
    fetchApproaching();
  }, [fetchApproaching, liveBuses]);

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Navigation className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          Passenger Arrival & Seat Finder
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Select your route and boarding stop to see approaching buses, live ETAs, and available seats.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <div>
            <label htmlFor="passenger-route" className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
              Bus Route
            </label>
            <select
              id="passenger-route"
              value={routeId}
              onChange={(e) => {
                const nextRouteId = e.target.value;
                setRouteId(nextRouteId);
                const r = routes.find((rt) => rt.id === nextRouteId);
                setStopId(r?.stops[0]?.id ?? "");
              }}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-medium"
            >
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  Route {r.routeNumber} — {r.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="passenger-stop" className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
              Your Boarding Stop
            </label>
            <select
              id="passenger-stop"
              value={stopId}
              onChange={(e) => setStopId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-medium"
            >
              {(selectedRoute?.stops ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  #{s.sequence} {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
            Approaching Buses ({approaching.length})
          </h2>
          <button
            type="button"
            onClick={fetchApproaching}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {approaching.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-slate-500">
            No active buses are currently approaching this stop on Route{" "}
            {selectedRoute?.routeNumber ?? ""}. Try selecting an upcoming stop further along the route.
          </div>
        ) : (
          approaching.map((bus) => {
            const seatsLabel =
              bus.seatsAvailable > 0
                ? `Seats available: ${bus.seatsAvailable}`
                : `Standing only (${bus.passengers}/${bus.capacity})`;

            return (
              <div
                key={bus.busId}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white text-base">
                      <Bus className="w-4 h-4 text-blue-600" />
                      {bus.busNumber}
                    </span>
                    <span
                      className="px-2 py-0.5 rounded-full text-xs font-bold text-white"
                      style={{ backgroundColor: bus.routeColor ?? "#2563eb" }}
                    >
                      {bus.routeNumber} · {bus.direction}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        bus.seatsAvailable > 10
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                          : bus.seatsAvailable > 0
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                            : "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300"
                      }`}
                    >
                      <Users className="w-3 h-3 inline mr-1" />
                      {seatsLabel}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-3 flex-wrap">
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" />
                      {formatDistance(bus.distanceToStopMeters)} away
                    </span>
                    <span>Speed: {bus.speedKmh.toFixed(0)} km/h</span>
                    <span>
                      Occupancy: {bus.passengers}/{bus.capacity}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4">
                  <div className="text-right">
                    <div className="text-xs text-slate-500 flex items-center justify-end gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      ETA
                    </div>
                    <div className="text-2xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                      {formatEta(bus.etaToStopSeconds)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onTrackBus(bus.busId)}
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-bold hover:opacity-90"
                  >
                    Track on Map
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
