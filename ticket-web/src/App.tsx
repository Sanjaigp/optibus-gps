import {
  ArrowLeftRight,
  Bus,
  CheckCircle2,
  CloudOff,
  CreditCard,
  LogOut,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  Ticket as TicketIcon,
  UserMinus,
  Wifi,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest, isSimulatedOffline, NetworkError, setSimulatedOffline } from "./api";
import {
  enqueueDropOff,
  enqueueTicket,
  getQueuedDropOffs,
  getQueuedTickets,
  removeQueuedDropOff,
  removeQueuedTickets,
} from "./db/offlineQueue";
import type {
  ActiveTrip,
  ConductorInfo,
  IssuedReceipt,
  LiveBusStats,
  Route,
  Stop,
} from "./types";

function getOrderedStops(stops: Stop[], direction: "outbound" | "inbound"): Stop[] {
  const sorted = [...stops].sort((a, b) => a.sequence - b.sequence);
  return direction === "inbound" ? sorted.reverse() : sorted;
}

function calculateFare(
  fromStop: Stop | undefined,
  toStop: Stop | undefined,
  passengerCount: number,
  isPass: boolean,
  fareRule: { baseFare: number; perStopFare: number } | null
): number {
  if (isPass) return 0;
  if (!fromStop || !toStop) return 0;
  const base = fareRule?.baseFare ?? 10;
  const perStop = fareRule?.perStopFare ?? 5;
  const hops = Math.max(1, Math.abs(toStop.sequence - fromStop.sequence));
  const perPassenger = base + Math.max(0, hops - 1) * perStop;
  return Number((perPassenger * passengerCount).toFixed(2));
}

// TODO: Integrate Web Bluetooth / Web Serial ESC-POS thermal printer SDK for 58mm handheld hardware
function printThermalEscPos(receipt: IssuedReceipt) {
  console.info("[ETM Printer Hook] Fallback to browser print for receipt", receipt.ticketNumber);
  window.print();
}

export function App() {
  const requestedBus = new URLSearchParams(window.location.search).get("bus")?.toUpperCase() ?? null;

  const [token, setToken] = useState<string | null>(() => {
    const savedConductor = localStorage.getItem("optibus_etm_conductor");
    if (requestedBus && savedConductor) {
      const parsed = JSON.parse(savedConductor) as ConductorInfo;
      if (parsed.busNumber !== requestedBus) {
        localStorage.removeItem("optibus_etm_token");
        localStorage.removeItem("optibus_etm_conductor");
        localStorage.removeItem("optibus_etm_trip");
        return null;
      }
    }
    return localStorage.getItem("optibus_etm_token");
  });
  const [conductor, setConductor] = useState<ConductorInfo | null>(() => {
    const raw = localStorage.getItem("optibus_etm_conductor");
    return raw ? JSON.parse(raw) : null;
  });

  // Login state
  const [busNumberInput, setBusNumberInput] = useState(() => requestedBus || "TN-37-KP-01");
  const [pinInput, setPinInput] = useState("1234");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // Trip & routes
  const [routes, setRoutes] = useState<Route[]>(() => {
    const cached = localStorage.getItem("optibus_etm_routes");
    return cached ? JSON.parse(cached) : [];
  });
  const [selectedRouteId, setSelectedRouteId] = useState("");
  const [direction, setDirection] = useState<"outbound" | "inbound">("outbound");
  const [activeTrip, setActiveTrip] = useState<ActiveTrip | null>(() => {
    const cached = localStorage.getItem("optibus_etm_trip");
    return cached ? JSON.parse(cached) : null;
  });

  // Live strip stats
  const [busStats, setBusStats] = useState<LiveBusStats>({
    passengers: 0,
    capacity: conductor?.capacity ?? 50,
    overCapacity: false,
    currentStop: null,
    nextStop: null,
    todayRevenue: 0,
    todayTickets: 0,
  });

  // Ticket issuance form
  const [fromStopId, setFromStopId] = useState("");
  const [toStopId, setToStopId] = useState("");
  const [passengerCount, setPassengerCount] = useState(1);
  const [isPass, setIsPass] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [receipt, setReceipt] = useState<IssuedReceipt | null>(null);

  // Drop-off & End trip modals
  const [showDropOff, setShowDropOff] = useState(false);
  const [dropOffCount, setDropOffCount] = useState(1);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [tripSummary, setTripSummary] = useState<{
    tickets: number;
    passengers: number;
    revenue: number;
  } | null>(null);

  // Offline queue state
  const [browserOnline, setBrowserOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [offlineSim, setOfflineSim] = useState(false);
  const isOnline = browserOnline && !offlineSim;
  const [queuedCount, setQueuedCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const refreshQueueCount = useCallback(async () => {
    const [tickets, dropOffs] = await Promise.all([getQueuedTickets(), getQueuedDropOffs()]);
    setQueuedCount(tickets.length + dropOffs.length);
  }, []);

  const syncOfflineQueue = useCallback(async () => {
    if (!token || !navigator.onLine || isSimulatedOffline()) return;
    setSyncing(true);
    try {
      const queuedTickets = await getQueuedTickets();
      if (queuedTickets.length > 0) {
        const payload = queuedTickets.map((t) => ({
          tripId: t.tripId,
          fromStopId: t.fromStopId,
          toStopId: t.toStopId,
          passengerCount: t.passengerCount,
          fare: t.fare,
          isPass: t.isPass,
          clientId: t.clientId,
          issuedAt: t.issuedAt,
        }));
        const res = await apiRequest<{ bus?: LiveBusStats }>(
          "/api/tickets/bulk",
          { method: "POST", body: JSON.stringify(payload) },
          token
        );
        await removeQueuedTickets(queuedTickets.map((t) => t.clientId));
        if (res.bus) setBusStats(res.bus);
      }

      const queuedDropOffs = await getQueuedDropOffs();
      for (const d of queuedDropOffs) {
        const res = await apiRequest<{ bus?: LiveBusStats }>(
          "/api/dropoff",
          {
            method: "POST",
            body: JSON.stringify({ tripId: d.tripId, count: d.count, stopId: d.stopId }),
          },
          token
        );
        if (d.id !== undefined) await removeQueuedDropOff(d.id);
        if (res.bus) setBusStats(res.bus);
      }

      if (queuedTickets.length > 0 || queuedDropOffs.length > 0) {
        setToast(`Synced ${queuedTickets.length + queuedDropOffs.length} offline item(s)`);
      }
      await refreshQueueCount();
    } catch {
      // Remain queued on network error
    } finally {
      setSyncing(false);
    }
  }, [token, offlineSim, refreshQueueCount]);

  useEffect(() => {
    refreshQueueCount();
    const handleOnline = () => {
      setBrowserOnline(true);
      syncOfflineQueue();
    };
    const handleOffline = () => setBrowserOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [refreshQueueCount, syncOfflineQueue]);

  function toggleSimulatedOffline() {
    const nextOffline = !offlineSim;
    setSimulatedOffline(nextOffline);
    setOfflineSim(nextOffline);
    if (!nextOffline) {
      syncOfflineQueue();
    }
  }

  // Load routes & active trip when authenticated
  const bootstrapSession = useCallback(async () => {
    if (!token) return;
    try {
      const routeRes = await apiRequest<{ routes: Route[] }>("/api/routes");
      setRoutes(routeRes.routes);
      localStorage.setItem("optibus_etm_routes", JSON.stringify(routeRes.routes));
      if (!selectedRouteId && routeRes.routes[0]) {
        setSelectedRouteId(routeRes.routes[0].id);
      }

      const activeRes = await apiRequest<{ trip: ActiveTrip | null; bus: LiveBusStats | null }>(
        "/api/trips/active",
        {},
        token
      );
      if (activeRes.trip) {
        setActiveTrip(activeRes.trip);
        localStorage.setItem("optibus_etm_trip", JSON.stringify(activeRes.trip));
      } else {
        setActiveTrip(null);
        localStorage.removeItem("optibus_etm_trip");
      }
      if (activeRes.bus) setBusStats(activeRes.bus);
    } catch (err) {
      if (!(err instanceof NetworkError)) {
        console.error(err);
      }
    }
  }, [token, selectedRouteId]);

  useEffect(() => {
    bootstrapSession();
  }, [bootstrapSession]);

  // Poll active stats lightly every 8s while online so live strip stays fresh with GPS stop progression
  useEffect(() => {
    if (!token || !activeTrip) return;
    const timer = setInterval(async () => {
      if (!navigator.onLine || isSimulatedOffline()) return;
      try {
        const res = await apiRequest<{ trip: ActiveTrip | null; bus: LiveBusStats | null }>(
          "/api/trips/active",
          {},
          token
        );
        if (res.bus) setBusStats(res.bus);
        if (res.trip) setActiveTrip(res.trip);
      } catch {
        // Ignore transient poll errors
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [token, activeTrip]);

  const orderedStops = useMemo(() => {
    if (!activeTrip) return [];
    return getOrderedStops(activeTrip.route.stops, activeTrip.direction);
  }, [activeTrip]);

  // Default From/To stops when trip loads or current stop advances
  useEffect(() => {
    if (orderedStops.length < 2) return;
    const defaultFrom =
      orderedStops.find((s) => s.id === busStats.currentStop?.id) ?? orderedStops[0];
    setFromStopId((prev) => (prev && orderedStops.some((s) => s.id === prev) ? prev : defaultFrom.id));
  }, [orderedStops, busStats.currentStop?.id]);

  const destinationStops = useMemo(() => {
    const fromIdx = orderedStops.findIndex((s) => s.id === fromStopId);
    if (fromIdx === -1) return orderedStops;
    return orderedStops.slice(fromIdx + 1);
  }, [orderedStops, fromStopId]);

  useEffect(() => {
    if (destinationStops.length > 0 && !destinationStops.some((s) => s.id === toStopId)) {
      setToStopId(destinationStops[0].id);
    }
  }, [destinationStops, toStopId]);

  const computedFare = useMemo(() => {
    const fromStop = orderedStops.find((s) => s.id === fromStopId);
    const toStop = orderedStops.find((s) => s.id === toStopId);
    return calculateFare(
      fromStop,
      toStop,
      passengerCount,
      isPass,
      activeTrip?.route.fareRule ?? null
    );
  }, [orderedStops, fromStopId, toStopId, passengerCount, isPass, activeTrip]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await apiRequest<{ token: string; conductor: ConductorInfo }>(
        "/api/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ busNumber: busNumberInput.trim(), pin: pinInput.trim() }),
        }
      );
      localStorage.setItem("optibus_etm_token", res.token);
      localStorage.setItem("optibus_etm_conductor", JSON.stringify(res.conductor));
      setToken(res.token);
      setConductor(res.conductor);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoggingIn(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem("optibus_etm_token");
    localStorage.removeItem("optibus_etm_conductor");
    localStorage.removeItem("optibus_etm_trip");
    setToken(null);
    setConductor(null);
    setActiveTrip(null);
  }

  async function handleStartTrip() {
    if (!token || !selectedRouteId) return;
    try {
      const res = await apiRequest<{ trip: ActiveTrip; bus: LiveBusStats }>(
        "/api/trips/start",
        {
          method: "POST",
          body: JSON.stringify({ routeId: selectedRouteId, direction }),
        },
        token
      );
      setActiveTrip(res.trip);
      localStorage.setItem("optibus_etm_trip", JSON.stringify(res.trip));
      if (res.bus) setBusStats(res.bus);
      setTripSummary(null);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Unable to start trip");
    }
  }

  async function handleIssueTicket() {
    if (!activeTrip || !fromStopId || !toStopId || !conductor) return;
    setIssuing(true);

    const clientId = crypto.randomUUID();
    const issuedAt = new Date().toISOString();
    const fromStop = orderedStops.find((s) => s.id === fromStopId);
    const toStop = orderedStops.find((s) => s.id === toStopId);

    const payload = {
      tripId: activeTrip.id,
      fromStopId,
      toStopId,
      passengerCount,
      fare: computedFare,
      isPass,
      clientId,
      issuedAt,
    };

    try {
      const res = await apiRequest<{ ticket: { ticketNumber: string }; bus?: LiveBusStats }>(
        "/api/tickets",
        { method: "POST", body: JSON.stringify(payload) },
        token
      );

      if (res.bus) setBusStats(res.bus);
      setReceipt({
        ticketNumber: res.ticket.ticketNumber,
        busNumber: conductor.busNumber,
        routeNumber: activeTrip.route.routeNumber,
        fromStopName: fromStop?.name ?? "",
        toStopName: toStop?.name ?? "",
        passengerCount,
        fare: computedFare,
        isPass,
        issuedAt,
        offlineQueued: false,
      });
    } catch (err) {
      if (err instanceof NetworkError) {
        await enqueueTicket({
          ...payload,
          fromStopName: fromStop?.name ?? "",
          toStopName: toStop?.name ?? "",
        });
        await refreshQueueCount();
        // Optimistically update local display while offline
        setBusStats((prev) => ({
          ...prev,
          passengers: prev.passengers + passengerCount,
          todayRevenue: Number((prev.todayRevenue + computedFare).toFixed(2)),
          todayTickets: prev.todayTickets + 1,
        }));
        setReceipt({
          ticketNumber: `OFF-${clientId.slice(0, 6).toUpperCase()}`,
          busNumber: conductor.busNumber,
          routeNumber: activeTrip.route.routeNumber,
          fromStopName: fromStop?.name ?? "",
          toStopName: toStop?.name ?? "",
          passengerCount,
          fare: computedFare,
          isPass,
          issuedAt,
          offlineQueued: true,
        });
      } else {
        setToast(err instanceof Error ? err.message : "Ticket failed");
      }
    } finally {
      setIssuing(false);
    }
  }

  async function handleConfirmDropOff() {
    if (!activeTrip) return;
    try {
      const res = await apiRequest<{ bus?: LiveBusStats }>(
        "/api/dropoff",
        {
          method: "POST",
          body: JSON.stringify({
            tripId: activeTrip.id,
            count: dropOffCount,
            stopId: fromStopId || null,
          }),
        },
        token
      );
      if (res.bus) setBusStats(res.bus);
      setToast(`Recorded drop-off of ${dropOffCount} passenger(s)`);
    } catch (err) {
      if (err instanceof NetworkError) {
        await enqueueDropOff({
          tripId: activeTrip.id,
          count: dropOffCount,
          stopId: fromStopId || null,
          createdAt: new Date().toISOString(),
        });
        await refreshQueueCount();
        setBusStats((prev) => ({
          ...prev,
          passengers: Math.max(0, prev.passengers - dropOffCount),
        }));
        setToast(`Offline: queued drop-off of ${dropOffCount}`);
      } else {
        setToast(err instanceof Error ? err.message : "Drop-off failed");
      }
    } finally {
      setShowDropOff(false);
      setDropOffCount(1);
    }
  }

  async function handleEndTrip() {
    if (!token) return;
    try {
      const res = await apiRequest<{
        summary: { tickets: number; passengers: number; revenue: number };
        bus: LiveBusStats;
      }>("/api/trips/end", { method: "POST" }, token);
      setTripSummary(res.summary);
      setActiveTrip(null);
      localStorage.removeItem("optibus_etm_trip");
      if (res.bus) setBusStats(res.bus);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Unable to end trip");
    } finally {
      setShowEndConfirm(false);
    }
  }

  // LOGIN SCREEN
  if (!token || !conductor) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col justify-center p-4 max-w-md mx-auto">
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-600 flex items-center justify-center">
              <Bus className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold">OptiBus Ticket Web</h1>
              <p className="text-xs text-slate-400">Conductor Handheld Terminal (ETM)</p>
            </div>
          </div>

          {loginError && (
            <div className="p-3 rounded-xl bg-red-950/70 border border-red-700 text-red-200 text-sm font-semibold">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="etm-bus" className="block text-xs font-bold uppercase text-slate-400 mb-1.5">
                Bus Number
              </label>
              <input
                id="etm-bus"
                type="text"
                value={busNumberInput}
                onChange={(e) => setBusNumberInput(e.target.value.toUpperCase())}
                required
                className="w-full px-4 py-3.5 rounded-2xl bg-slate-800 border border-slate-700 text-lg font-bold tracking-wide focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {["TN-37-KP-01", "TN-09-1234", "TN-01-2102", "TN-09-2701"].map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBusNumberInput(b)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-mono text-slate-300"
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="etm-pin" className="block text-xs font-bold uppercase text-slate-400 mb-1.5">
                Conductor PIN
              </label>
              <input
                id="etm-pin"
                type="password"
                inputMode="numeric"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                required
                className="w-full px-4 py-3.5 rounded-2xl bg-slate-800 border border-slate-700 text-lg font-bold tracking-widest focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full py-4 rounded-2xl bg-blue-600 hover:bg-blue-500 active:scale-[0.99] text-white font-extrabold text-lg shadow-lg disabled:opacity-50"
            >
              {loggingIn ? "Signing In..." : "LOGIN TO ETM"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white max-w-md mx-auto flex flex-col">
      {/* Offline / Queue Banner */}
      {(!isOnline || queuedCount > 0) && (
        <div
          data-testid="offline-banner"
          className="no-print px-4 py-2.5 bg-amber-500 text-slate-950 font-extrabold text-xs flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-1.5">
            <CloudOff className="w-4 h-4 shrink-0" />
            {!isOnline
              ? `Offline: ${queuedCount} ticket${queuedCount === 1 ? "" : "s"} waiting`
              : `${queuedCount} queued ticket${queuedCount === 1 ? "" : "s"} ready to upload`}
          </span>
          {isOnline && queuedCount > 0 && (
            <button
              type="button"
              onClick={syncOfflineQueue}
              disabled={syncing}
              className="px-2.5 py-1 rounded-lg bg-slate-950 text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`} />
              Sync Now
            </button>
          )}
        </div>
      )}

      {/* Top Live Strip */}
      <header className="no-print bg-slate-900 border-b border-slate-800 px-3 py-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-extrabold text-sm text-blue-400">{conductor.busNumber}</span>
            <span className="text-xs text-slate-400">· {conductor.name}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="network-toggle"
              onClick={toggleSimulatedOffline}
              title="Toggle offline mode simulation"
              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                isOnline
                  ? "bg-emerald-950 border-emerald-800 text-emerald-400"
                  : "bg-amber-950 border-amber-700 text-amber-300"
              }`}
            >
              {isOnline ? <Wifi className="w-3 h-3" /> : <CloudOff className="w-3 h-3" />}
              {isOnline ? "Online" : "Offline"}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Log out"
              className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="bg-slate-800/80 rounded-xl py-1.5 px-2">
            <div className="text-[10px] uppercase text-slate-400 font-bold">On Board</div>
            <div
              data-testid="etm-passengers"
              className={`text-base font-extrabold tabular-nums ${
                busStats.overCapacity ? "text-red-400" : "text-white"
              }`}
            >
              {busStats.passengers}/{busStats.capacity}
            </div>
          </div>
          <div className="bg-slate-800/80 rounded-xl py-1.5 px-2">
            <div className="text-[10px] uppercase text-slate-400 font-bold">Current Stop</div>
            <div className="text-xs font-bold truncate mt-0.5">
              {busStats.currentStop?.name ?? orderedStops[0]?.name ?? "—"}
            </div>
          </div>
          <div className="bg-slate-800/80 rounded-xl py-1.5 px-2">
            <div className="text-[10px] uppercase text-slate-400 font-bold">Today</div>
            <div className="text-base font-extrabold text-emerald-400 tabular-nums">
              ₹{busStats.todayRevenue.toFixed(0)}
            </div>
          </div>
        </div>
      </header>

      {toast && (
        <div className="no-print mx-3 mt-2 px-3 py-2 rounded-xl bg-blue-900/60 border border-blue-700 text-xs font-semibold flex justify-between items-center">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="underline">
            OK
          </button>
        </div>
      )}

      {/* START TRIP SCREEN */}
      {!activeTrip ? (
        <main className="no-print flex-1 p-4 space-y-5">
          {tripSummary && (
            <div className="p-4 rounded-2xl bg-emerald-950/60 border border-emerald-700 space-y-2">
              <div className="flex items-center gap-2 font-extrabold text-emerald-300">
                <CheckCircle2 className="w-5 h-5" />
                Trip Completed Summary
              </div>
              <div className="grid grid-cols-3 gap-2 text-center pt-1">
                <div>
                  <div className="text-[11px] text-slate-400">Tickets</div>
                  <div className="text-lg font-extrabold">{tripSummary.tickets}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Passengers</div>
                  <div className="text-lg font-extrabold">{tripSummary.passengers}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Revenue</div>
                  <div className="text-lg font-extrabold text-emerald-400">
                    ₹{tripSummary.revenue.toFixed(0)}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
            <h2 className="text-lg font-extrabold">Start New Trip</h2>

            <div>
              <label htmlFor="etm-route" className="block text-xs font-bold uppercase text-slate-400 mb-1.5">
                Select Route
              </label>
              <select
                id="etm-route"
                value={selectedRouteId}
                onChange={(e) => setSelectedRouteId(e.target.value)}
                className="w-full px-4 py-3.5 rounded-2xl bg-slate-800 border border-slate-700 text-base font-bold"
              >
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.routeNumber} — {r.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-xs font-bold uppercase text-slate-400 mb-1.5">
                Direction
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(["outbound", "inbound"] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => setDirection(dir)}
                    className={`py-3.5 rounded-2xl font-extrabold text-sm capitalize flex items-center justify-center gap-1.5 border ${
                      direction === dir
                        ? "bg-blue-600 border-blue-500 text-white"
                        : "bg-slate-800 border-slate-700 text-slate-300"
                    }`}
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                    {dir}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleStartTrip}
              className="w-full py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-lg shadow-lg"
            >
              START TRIP
            </button>
          </div>
        </main>
      ) : (
        /* ISSUE TICKET SCREEN */
        <main className="no-print flex-1 p-3.5 space-y-3.5">
          <div className="flex items-center justify-between px-1">
            <span
              className="px-3 py-1 rounded-full text-xs font-extrabold text-white"
              style={{ backgroundColor: activeTrip.route.color }}
            >
              Route {activeTrip.route.routeNumber} · {activeTrip.direction}
            </span>
            <button
              type="button"
              onClick={() => setShowEndConfirm(true)}
              className="px-3 py-1.5 rounded-xl bg-rose-950 border border-rose-700 text-rose-200 text-xs font-extrabold"
            >
              End Trip
            </button>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-4">
            {/* From Stop */}
            <div>
              <label htmlFor="from-stop" className="block text-xs font-bold uppercase text-slate-400 mb-1">
                From Stop
              </label>
              <select
                id="from-stop"
                value={fromStopId}
                onChange={(e) => setFromStopId(e.target.value)}
                className="w-full px-3.5 py-3 rounded-2xl bg-slate-800 border border-slate-700 text-base font-bold"
              >
                {orderedStops.slice(0, -1).map((s) => (
                  <option key={s.id} value={s.id}>
                    #{s.sequence} {s.name}
                  </option>
                ))}
              </select>
            </div>

            {/* To Stop */}
            <div>
              <label htmlFor="to-stop" className="block text-xs font-bold uppercase text-slate-400 mb-1">
                Destination Stop
              </label>
              <select
                id="to-stop"
                value={toStopId}
                onChange={(e) => setToStopId(e.target.value)}
                className="w-full px-3.5 py-3 rounded-2xl bg-slate-800 border border-slate-700 text-base font-bold"
              >
                {destinationStops.map((s) => (
                  <option key={s.id} value={s.id}>
                    #{s.sequence} {s.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Passenger Stepper & Pass Toggle */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="block text-xs font-bold uppercase text-slate-400 mb-1">
                  Passengers
                </span>
                <div className="flex items-center justify-between bg-slate-800 border border-slate-700 rounded-2xl p-1">
                  <button
                    type="button"
                    aria-label="Decrease passengers"
                    onClick={() => setPassengerCount((c) => Math.max(1, c - 1))}
                    className="w-12 h-12 rounded-xl bg-slate-700 active:bg-slate-600 flex items-center justify-center"
                  >
                    <Minus className="w-5 h-5" />
                  </button>
                  <span data-testid="ticket-pax-count" className="text-2xl font-extrabold tabular-nums">
                    {passengerCount}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase passengers"
                    onClick={() => setPassengerCount((c) => Math.min(20, c + 1))}
                    className="w-12 h-12 rounded-xl bg-blue-600 active:bg-blue-500 flex items-center justify-center"
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold uppercase text-slate-400 mb-1">
                  Concession
                </span>
                <button
                  type="button"
                  onClick={() => setIsPass((p) => !p)}
                  className={`w-full h-[58px] rounded-2xl border font-extrabold text-sm flex items-center justify-center gap-2 ${
                    isPass
                      ? "bg-amber-500 border-amber-400 text-slate-950"
                      : "bg-slate-800 border-slate-700 text-slate-300"
                  }`}
                >
                  <CreditCard className="w-4 h-4" />
                  {isPass ? "PASS HOLDER (₹0)" : "Pass Holder"}
                </button>
              </div>
            </div>

            {/* Fare Summary + Issue Button */}
            <div className="pt-1 space-y-3">
              <div className="flex items-center justify-between px-2">
                <span className="text-sm font-semibold text-slate-400">Total Fare</span>
                <span className="text-3xl font-extrabold text-emerald-400 tabular-nums">
                  ₹{computedFare.toFixed(0)}
                </span>
              </div>

              <button
                type="button"
                disabled={issuing || !fromStopId || !toStopId}
                onClick={handleIssueTicket}
                className="w-full py-5 rounded-2xl bg-blue-600 hover:bg-blue-500 active:scale-[0.99] text-white font-extrabold text-xl shadow-xl flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <TicketIcon className="w-6 h-6" />
                {issuing ? "ISSUING..." : "ISSUE TICKET"}
              </button>
            </div>
          </div>

          {/* Drop-off Action */}
          <button
            type="button"
            onClick={() => setShowDropOff(true)}
            className="w-full py-4 rounded-2xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-200 font-extrabold text-base flex items-center justify-center gap-2"
          >
            <UserMinus className="w-5 h-5 text-amber-400" />
            Record Passenger Drop-Off
          </button>
        </main>
      )}

      {/* RECEIPT PREVIEW MODAL (58mm Print Ready) */}
      {receipt && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-white text-slate-950 rounded-2xl p-5 w-full max-w-xs space-y-4 shadow-2xl">
            <div className="receipt-58mm space-y-2 font-mono text-xs">
              <div className="text-center border-b border-dashed border-slate-400 pb-2">
                <div className="text-base font-extrabold">OPTIBUS TRANSIT</div>
                <div>GOVT BUS TICKET</div>
                {receipt.offlineQueued && (
                  <div className="font-bold text-amber-700">[OFFLINE QUEUED]</div>
                )}
              </div>
              <div className="flex justify-between">
                <span>Ticket:</span>
                <strong>{receipt.ticketNumber}</strong>
              </div>
              <div className="flex justify-between">
                <span>Bus / Route:</span>
                <strong>
                  {receipt.busNumber} ({receipt.routeNumber})
                </strong>
              </div>
              <div className="flex justify-between">
                <span>From:</span>
                <strong className="text-right">{receipt.fromStopName}</strong>
              </div>
              <div className="flex justify-between">
                <span>To:</span>
                <strong className="text-right">{receipt.toStopName}</strong>
              </div>
              <div className="flex justify-between">
                <span>Passengers:</span>
                <strong>{receipt.passengerCount}</strong>
              </div>
              <div className="flex justify-between text-sm border-t border-dashed border-slate-400 pt-2">
                <span>{receipt.isPass ? "PASS HOLDER:" : "TOTAL FARE:"}</span>
                <strong>₹{receipt.fare.toFixed(2)}</strong>
              </div>
              <div className="text-center text-[10px] text-slate-600 pt-1">
                {new Date(receipt.issuedAt).toLocaleString()}
              </div>
            </div>

            <div className="no-print grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => printThermalEscPos(receipt)}
                className="py-3 rounded-xl bg-slate-900 text-white font-bold text-sm flex items-center justify-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Print
              </button>
              <button
                type="button"
                onClick={() => setReceipt(null)}
                className="py-3 rounded-xl bg-blue-600 text-white font-bold text-sm"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DROP-OFF MODAL */}
      {showDropOff && (
        <div className="no-print fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 w-full max-w-xs space-y-4">
            <h3 className="text-lg font-extrabold">Confirm Drop-Off</h3>
            <p className="text-xs text-slate-400">
              Reduce on-board passenger count manually when passengers alight early.
            </p>
            <div className="flex items-center justify-between bg-slate-800 rounded-2xl p-2">
              <button
                type="button"
                onClick={() => setDropOffCount((c) => Math.max(1, c - 1))}
                className="w-12 h-12 rounded-xl bg-slate-700 flex items-center justify-center"
              >
                <Minus className="w-5 h-5" />
              </button>
              <span className="text-3xl font-extrabold tabular-nums">{dropOffCount}</span>
              <button
                type="button"
                onClick={() => setDropOffCount((c) => Math.min(50, c + 1))}
                className="w-12 h-12 rounded-xl bg-amber-600 flex items-center justify-center"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowDropOff(false)}
                className="py-3 rounded-xl bg-slate-800 font-bold text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDropOff}
                className="py-3 rounded-xl bg-amber-500 text-slate-950 font-extrabold text-sm"
              >
                Confirm -{dropOffCount}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* END TRIP CONFIRM MODAL */}
      {showEndConfirm && (
        <div className="no-print fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 w-full max-w-xs space-y-4">
            <h3 className="text-lg font-extrabold">End Current Trip?</h3>
            <p className="text-xs text-slate-400">
              This closes the active trip on the OptiBus Dashboard and shows your final revenue summary.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowEndConfirm(false)}
                className="py-3 rounded-xl bg-slate-800 font-bold text-sm"
              >
                Keep Active
              </button>
              <button
                type="button"
                onClick={handleEndTrip}
                className="py-3 rounded-xl bg-rose-600 text-white font-extrabold text-sm"
              >
                End Trip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
