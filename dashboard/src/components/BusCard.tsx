import {
  AlertTriangle,
  Bus,
  Clock,
  Cpu,
  Gauge,
  MapPin,
  Navigation,
  Smartphone,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { LiveBusCard } from "../types";
import { formatEta, formatRelativeTime } from "../utils/format";

interface BusCardProps {
  bus: LiveBusCard;
  onClose: () => void;
}

export function BusCard({ bus, onClose }: BusCardProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const occupancyPct = bus.capacity > 0 ? Math.round((bus.passengers / bus.capacity) * 100) : 0;
  const clampedPct = Math.min(100, occupancyPct);
  const isOverSpeed = bus.speedKmh > 60;

  let barColor = "bg-emerald-500";
  if (occupancyPct > 90) barColor = "bg-red-500";
  else if (occupancyPct > 70) barColor = "bg-amber-500";

  return (
    <aside
      aria-label={`Bus details for ${bus.busNumber}`}
      className="fixed z-30 bottom-0 left-0 right-0 md:bottom-4 md:left-auto md:right-4 md:top-20 md:w-96 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-t-2xl md:rounded-2xl shadow-2xl flex flex-col max-h-[76vh] md:max-h-none overflow-hidden"
    >
      {/* Header */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-lg font-bold text-slate-900 dark:text-white">
              <Bus className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              {bus.busNumber}
            </span>
            {bus.routeNumber && (
              <span
                className="px-2.5 py-0.5 rounded-full text-xs font-bold text-white"
                style={{ backgroundColor: bus.routeColor ?? "#2563eb" }}
              >
                Route {bus.routeNumber}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {bus.routeName
              ? `${bus.routeName} (${bus.direction ?? "outbound"})`
              : "No active trip"}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close bus details"
          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="p-4 space-y-4 overflow-y-auto">
        {/* Alert Badges */}
        {(!bus.gpsFix || !bus.gpsOnline || !bus.ticketOnline || bus.overCapacity) && (
          <div className="flex flex-wrap gap-1.5">
            {!bus.gpsFix && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5" />
                No GPS fix
              </span>
            )}
            {!bus.gpsOnline && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300">
                <WifiOff className="w-3.5 h-3.5" />
                GPS Offline
              </span>
            )}
            {!bus.ticketOnline && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300">
                <WifiOff className="w-3.5 h-3.5" />
                Ticket Machine Offline
              </span>
            )}
            {bus.overCapacity && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">
                <AlertTriangle className="w-3.5 h-3.5" />
                Over Capacity
              </span>
            )}
          </div>
        )}

        {/* Speed & ETA Grid */}
        <div className="grid grid-cols-2 gap-3">
          <div
            className={`p-3.5 rounded-xl border ${
              isOverSpeed
                ? "border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950/40"
                : "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50"
            }`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1">
                <Gauge className="w-3.5 h-3.5" />
                Live Speed
              </span>
              {isOverSpeed && (
                <span className="text-[10px] font-bold uppercase text-red-600 dark:text-red-400">
                  Over 60
                </span>
              )}
            </div>
            <div
              data-testid="bus-card-speed"
              className={`mt-1 text-3xl font-extrabold tabular-nums ${
                isOverSpeed ? "text-red-600 dark:text-red-400" : "text-slate-900 dark:text-white"
              }`}
            >
              {bus.speedKmh.toFixed(1)}
              <span className="text-sm font-semibold ml-1 opacity-70">km/h</span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Navigation className="w-3.5 h-3.5" />
              Next Stop ETA
            </div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {formatEta(bus.etaSeconds)}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">
              {bus.nextStop ? bus.nextStop.name : "End of route"}
            </p>
          </div>
        </div>

        {/* Occupancy Progress Bar */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
          <div className="flex items-center justify-between mb-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Passengers on Board
            </span>
            <span
              data-testid="bus-card-passengers"
              className="text-sm font-bold tabular-nums text-slate-900 dark:text-white"
            >
              {bus.passengers} / {bus.capacity}{" "}
              <span className="text-xs font-medium text-slate-500">({occupancyPct}%)</span>
            </span>
          </div>
          <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
              style={{ width: `${clampedPct}%` }}
            />
          </div>
          {bus.overCapacity && (
            <p className="text-xs font-semibold text-red-600 dark:text-red-400 mt-1.5">
              Warning: Exceeds seated capacity by {bus.passengers - bus.capacity} passengers
            </p>
          )}
        </div>

        {/* Current Stop & Coordinates */}
        <div className="flex items-center justify-between text-xs px-1 text-slate-600 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-emerald-600" />
            Last stop: <strong className="text-slate-800 dark:text-slate-200">{bus.currentStop?.name ?? "—"}</strong>
          </span>
          <span className="flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            {formatRelativeTime(bus.lastSeen, nowMs)}
          </span>
        </div>

        {/* Device Status & IPs */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          <div className="p-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-slate-500" />
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-200">GPS Unit (ESP32)</div>
                <div className="text-slate-500 font-mono text-[11px]">IP: {bus.gpsIp ?? "Not connected"}</div>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold ${
                bus.gpsOnline
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                  : "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300"
              }`}
            >
              {bus.gpsOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              {bus.gpsOnline ? "Online" : "Offline"}
            </span>
          </div>

          <div className="p-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-slate-500" />
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-200">Ticket Machine</div>
                <div className="text-slate-500 font-mono text-[11px]">IP: {bus.ticketIp ?? "Not connected"}</div>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold ${
                bus.ticketOnline
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                  : "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300"
              }`}
            >
              {bus.ticketOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              {bus.ticketOnline ? "Online" : "Offline"}
            </span>
          </div>
          <div className="p-2.5 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between">
            <span className="text-[11px] text-slate-500">Conductor Handheld (ETM)</span>
            <a
              href={`http://localhost:5174/?bus=${encodeURIComponent(bus.busNumber)}`}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
            >
              Open Ticket Web →
            </a>
          </div>
        </div>
      </div>
    </aside>
  );
}
