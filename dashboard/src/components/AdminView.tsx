import {
  Activity,
  BarChart3,
  Bus,
  Copy,
  History,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  Route as RouteIcon,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiFetch } from "../api";
import type { LiveBusCard, RouteInfo } from "../types";
import { formatRelativeTime } from "../utils/format";
import { TripReplayMap } from "./TripReplayMap";

interface AdminViewProps {
  liveBuses: LiveBusCard[];
  onRoutesChanged: () => void;
}

interface AdminOverview {
  buses: { id: string; busNumber: string; capacity: number; status: string }[];
  routes: RouteInfo[];
  devices: {
    id: string;
    busId: string;
    busNumber: string;
    type: string;
    ipAddress: string;
    lastSeenAt: string;
    gpsFix: boolean;
    online: boolean;
  }[];
  conductors: { id: string; name: string; busId: string; busNumber: string }[];
}

export function AdminView({ liveBuses, onRoutesChanged }: AdminViewProps) {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("optibus_admin_token"));
  const [email, setEmail] = useState("admin@optibus.gov");
  const [password, setPassword] = useState("Admin@1234");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [tab, setTab] = useState<"fleet" | "history" | "reports" | "routes">("fleet");

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [revealedKey, setRevealedKey] = useState<{ busNumber: string; apiKey: string } | null>(null);

  // New bus form
  const [newBusNumber, setNewBusNumber] = useState("");
  const [newBusCapacity, setNewBusCapacity] = useState(50);

  // History state
  const [historyBusId, setHistoryBusId] = useState("");
  const [historyDate, setHistoryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [historyData, setHistoryData] = useState<{ locations: any[]; trips: any[] } | null>(null);

  // Reports state
  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dailyReport, setDailyReport] = useState<any>(null);
  const [crowdedReport, setCrowdedReport] = useState<any>(null);

  // Route & fare edit state
  const [fareDrafts, setFareDrafts] = useState<Record<string, { baseFare: number; perStopFare: number }>>({});
  const [newRouteNum, setNewRouteNum] = useState("");
  const [newRouteName, setNewRouteName] = useState("");
  const [newRouteColor, setNewRouteColor] = useState("#7c3aed");
  const [stopDrafts, setStopDrafts] = useState<Record<string, { name: string; sequence: number; lat: string; lng: string }>>({});

  const loadOverview = useCallback(async () => {
    if (!token) return;
    try {
      const data = await apiFetch<AdminOverview>("/api/admin/overview", {}, token);
      setOverview(data);
      if (!historyBusId && data.buses.length > 0) {
        setHistoryBusId(data.buses[0].id);
      }
      const nextFares: Record<string, { baseFare: number; perStopFare: number }> = {};
      for (const r of data.routes) {
        nextFares[r.id] = {
          baseFare: r.fareRule?.baseFare ?? 10,
          perStopFare: r.fareRule?.perStopFare ?? 5,
        };
      }
      setFareDrafts(nextFares);
    } catch {
      localStorage.removeItem("optibus_admin_token");
      setToken(null);
    }
  }, [token, historyBusId]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const loadReports = useCallback(async () => {
    try {
      const [daily, crowded] = await Promise.all([
        apiFetch(`/api/reports/daily?date=${encodeURIComponent(reportDate)}`),
        apiFetch("/api/reports/crowded"),
      ]);
      setDailyReport(daily);
      setCrowdedReport(crowded);
    } catch (err) {
      console.error(err);
    }
  }, [reportDate]);

  useEffect(() => {
    if (token && tab === "reports") {
      loadReports();
    }
  }, [token, tab, loadReports]);

  const loadHistory = useCallback(async () => {
    if (!historyBusId) return;
    try {
      const data = await apiFetch<{ locations: any[]; trips: any[] }>(
        `/api/buses/${encodeURIComponent(historyBusId)}/history?date=${encodeURIComponent(historyDate)}`
      );
      setHistoryData(data);
    } catch (err) {
      console.error(err);
    }
  }, [historyBusId, historyDate]);

  useEffect(() => {
    if (token && tab === "history" && historyBusId) {
      loadHistory();
    }
  }, [token, tab, historyBusId, historyDate, loadHistory]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    try {
      const res = await apiFetch<{ token: string }>("/api/auth/admin/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      localStorage.setItem("optibus_admin_token", res.token);
      setToken(res.token);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Login failed");
    }
  }

  function handleLogout() {
    localStorage.removeItem("optibus_admin_token");
    setToken(null);
    setOverview(null);
  }

  async function handleCreateBus(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !newBusNumber.trim()) return;
    try {
      const res = await apiFetch<{ bus: { busNumber: string }; apiKey: string }>(
        "/api/admin/buses",
        {
          method: "POST",
          body: JSON.stringify({ busNumber: newBusNumber.trim(), capacity: Number(newBusCapacity) }),
        },
        token
      );
      setRevealedKey({ busNumber: res.bus.busNumber, apiKey: res.apiKey });
      setNewBusNumber("");
      await loadOverview();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Failed to create bus");
    }
  }

  async function handleRegenerateKey(busId: string) {
    if (!token) return;
    try {
      const res = await apiFetch<{ bus: { busNumber: string }; apiKey: string }>(
        `/api/admin/buses/${busId}/regenerate-key`,
        { method: "POST" },
        token
      );
      setRevealedKey({ busNumber: res.bus.busNumber, apiKey: res.apiKey });
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Failed to regenerate API key");
    }
  }

  async function handleSaveFare(routeId: string) {
    if (!token) return;
    const draft = fareDrafts[routeId];
    if (!draft) return;
    try {
      await apiFetch(
        `/api/admin/routes/${routeId}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            baseFare: Number(draft.baseFare),
            perStopFare: Number(draft.perStopFare),
          }),
        },
        token
      );
      setStatusMsg("Fare rule updated.");
      await loadOverview();
      onRoutesChanged();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Failed to update fare");
    }
  }

  async function handleCreateRoute(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !newRouteNum.trim() || !newRouteName.trim()) return;
    try {
      await apiFetch(
        "/api/admin/routes",
        {
          method: "POST",
          body: JSON.stringify({
            routeNumber: newRouteNum.trim(),
            name: newRouteName.trim(),
            color: newRouteColor,
          }),
        },
        token
      );
      setNewRouteNum("");
      setNewRouteName("");
      await loadOverview();
      onRoutesChanged();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Failed to create route");
    }
  }

  async function handleAddStop(routeId: string) {
    if (!token) return;
    const draft = stopDrafts[routeId];
    if (!draft || !draft.name.trim()) return;
    try {
      await apiFetch(
        `/api/admin/routes/${routeId}/stops`,
        {
          method: "POST",
          body: JSON.stringify({
            name: draft.name.trim(),
            sequence: Number(draft.sequence),
            lat: Number(draft.lat),
            lng: Number(draft.lng),
          }),
        },
        token
      );
      setStopDrafts((prev) => ({ ...prev, [routeId]: { name: "", sequence: draft.sequence + 1, lat: "", lng: "" } }));
      await loadOverview();
      onRoutesChanged();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Failed to add stop");
    }
  }

  async function handleDeleteStop(stopId: string) {
    if (!token) return;
    try {
      await apiFetch(`/api/admin/stops/${stopId}`, { method: "DELETE" }, token);
      await loadOverview();
      onRoutesChanged();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Failed to delete stop");
    }
  }

  if (!token) {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <form
          onSubmit={handleLogin}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-lg space-y-4"
        >
          <div className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
            <ShieldCheck className="w-6 h-6 text-blue-600" />
            OptiBus Admin Sign In
          </div>
          <p className="text-xs text-slate-500">
            Access fleet management, device IPs, trip replays, and daily revenue reports.
          </p>
          {loginError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs text-red-600 dark:text-red-300 font-medium">
              {loginError}
            </div>
          )}
          <div>
            <label htmlFor="admin-email" className="block text-xs font-semibold mb-1">
              Email
            </label>
            <input
              id="admin-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
          </div>
          <div>
            <label htmlFor="admin-password" className="block text-xs font-semibold mb-1">
              Password
            </label>
            <input
              id="admin-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center justify-center gap-2"
          >
            <Lock className="w-4 h-4" />
            Sign In
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: "fleet", label: "Fleet & Devices", icon: Activity },
            { id: "history", label: "Trip History & Replay", icon: History },
            { id: "reports", label: "Revenue & Crowded Reports", icon: BarChart3 },
            { id: "routes", label: "Routes, Stops & Fares", icon: RouteIcon },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as any)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                  tab === item.id
                    ? "bg-blue-600 text-white shadow-sm"
                    : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs font-semibold text-blue-700 dark:text-blue-300 flex justify-between">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Revealed API Key Modal */}
      {revealedKey && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-amber-900 dark:text-amber-200">
              API Key for {revealedKey.busNumber} (save now — shown once)
            </span>
            <button
              type="button"
              onClick={() => setRevealedKey(null)}
              className="text-xs font-bold underline text-amber-800 dark:text-amber-300"
            >
              Close
            </button>
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 font-mono text-xs border border-amber-200 dark:border-amber-800">
              {revealedKey.apiKey}
            </code>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(revealedKey.apiKey)}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-amber-600 text-white text-xs font-bold"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy
            </button>
          </div>
        </div>
      )}

      {/* FLEET & DEVICES */}
      {tab === "fleet" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Bus className="w-5 h-5 text-blue-600" />
                Live Fleet Table
              </h2>
              <form onSubmit={handleCreateBus} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Bus Number (e.g. TN-09-9999)"
                  value={newBusNumber}
                  onChange={(e) => setNewBusNumber(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <input
                  type="number"
                  min={10}
                  max={120}
                  value={newBusCapacity}
                  onChange={(e) => setNewBusCapacity(Number(e.target.value))}
                  aria-label="Bus capacity"
                  className="w-20 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Bus
                </button>
              </form>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 pr-3">Bus</th>
                    <th className="py-2.5 pr-3">Route</th>
                    <th className="py-2.5 pr-3">Speed</th>
                    <th className="py-2.5 pr-3">Occupancy</th>
                    <th className="py-2.5 pr-3">GPS IP / Status</th>
                    <th className="py-2.5 pr-3">Ticket IP / Status</th>
                    <th className="py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {liveBuses.map((b) => (
                    <tr key={b.busId}>
                      <td className="py-3 pr-3 font-bold">{b.busNumber}</td>
                      <td className="py-3 pr-3">{b.routeNumber ? `${b.routeNumber} (${b.direction})` : "Idle"}</td>
                      <td className={`py-3 pr-3 font-bold ${b.speedKmh > 60 ? "text-red-600" : ""}`}>
                        {b.speedKmh.toFixed(1)} km/h
                      </td>
                      <td className="py-3 pr-3">
                        {b.passengers}/{b.capacity}
                      </td>
                      <td className="py-3 pr-3 font-mono">
                        <span className={b.gpsOnline ? "text-emerald-600" : "text-rose-500"}>
                          {b.gpsOnline ? "●" : "○"}
                        </span>{" "}
                        {b.gpsIp ?? "—"}
                      </td>
                      <td className="py-3 pr-3 font-mono">
                        <span className={b.ticketOnline ? "text-emerald-600" : "text-rose-500"}>
                          {b.ticketOnline ? "●" : "○"}
                        </span>{" "}
                        {b.ticketIp ?? "—"}
                      </td>
                      <td className="py-3">
                        <button
                          type="button"
                          onClick={() => handleRegenerateKey(b.busId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold"
                        >
                          <KeyRound className="w-3 h-3" />
                          Rotate Key
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
            <h2 className="text-base font-bold mb-3">Registered Device Status</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3">Bus</th>
                    <th className="py-2 pr-3">Device Type</th>
                    <th className="py-2 pr-3">IP Address</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Last Seen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(overview?.devices ?? []).map((d) => (
                    <tr key={d.id}>
                      <td className="py-2.5 pr-3 font-semibold">{d.busNumber}</td>
                      <td className="py-2.5 pr-3 uppercase font-bold">{d.type}</td>
                      <td className="py-2.5 pr-3 font-mono">{d.ipAddress}</td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            d.online
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                              : "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300"
                          }`}
                        >
                          {d.online ? "Online" : "Offline"}
                        </span>
                      </td>
                      <td className="py-2.5 text-slate-500">{formatRelativeTime(d.lastSeenAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* HISTORY & REPLAY */}
      {tab === "history" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={historyBusId}
              onChange={(e) => setHistoryBusId(e.target.value)}
              aria-label="Select bus for history"
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
            >
              {(overview?.buses ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.busNumber}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={historyDate}
              onChange={(e) => setHistoryDate(e.target.value)}
              aria-label="History date"
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <button
              type="button"
              onClick={loadHistory}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
            >
              Load History
            </button>
          </div>

          <TripReplayMap locations={historyData?.locations ?? []} />

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">Route</th>
                  <th className="py-2 pr-3">Direction</th>
                  <th className="py-2 pr-3">Started</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Tickets</th>
                  <th className="py-2 pr-3">Passengers</th>
                  <th className="py-2">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(historyData?.trips ?? []).map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 pr-3 font-bold">
                      {t.routeNumber} — {t.routeName}
                    </td>
                    <td className="py-2.5 pr-3">{t.direction}</td>
                    <td className="py-2.5 pr-3">{new Date(t.startedAt).toLocaleTimeString()}</td>
                    <td className="py-2.5 pr-3 uppercase font-semibold">{t.status}</td>
                    <td className="py-2.5 pr-3">{t.tickets}</td>
                    <td className="py-2.5 pr-3">{t.passengers}</td>
                    <td className="py-2.5 font-bold">₹{t.revenue.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REPORTS */}
      {tab === "reports" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold">Daily Revenue & Passenger Report</h2>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  aria-label="Report date"
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <button
                  type="button"
                  onClick={loadReports}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
                >
                  Refresh
                </button>
              </div>
            </div>

            {dailyReport && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-xs text-slate-500">Total Tickets</div>
                    <div className="text-2xl font-extrabold mt-1">{dailyReport.totals.tickets}</div>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-xs text-slate-500">Total Passengers</div>
                    <div className="text-2xl font-extrabold mt-1">{dailyReport.totals.passengers}</div>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <div className="text-xs text-slate-500">Total Revenue</div>
                    <div className="text-2xl font-extrabold text-emerald-600 mt-1">
                      ₹{dailyReport.totals.revenue.toFixed(2)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="h-64">
                    <h3 className="text-xs font-bold uppercase text-slate-500 mb-2">Revenue by Route (₹)</h3>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dailyReport.byRoute}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                        <XAxis dataKey="routeNumber" fontSize={12} />
                        <YAxis fontSize={12} />
                        <Tooltip />
                        <Bar dataKey="revenue" fill="#2563eb" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="h-64">
                    <h3 className="text-xs font-bold uppercase text-slate-500 mb-2">Passengers by Bus</h3>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dailyReport.byBus}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                        <XAxis dataKey="busNumber" fontSize={11} />
                        <YAxis fontSize={12} />
                        <Tooltip />
                        <Bar dataKey="passengers" fill="#059669" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </>
            )}
          </div>

          {crowdedReport && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
              <h2 className="text-base font-bold">Crowded Routes & Peak Boarding Stops</h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="overflow-x-auto">
                  <h3 className="text-xs font-bold uppercase text-slate-500 mb-2">Route Occupancy</h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 pr-3">Route</th>
                        <th className="py-2 pr-3">Buses</th>
                        <th className="py-2 pr-3">Live Load</th>
                        <th className="py-2">Recent Boardings</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {crowdedReport.crowdedRoutes.map((r: any) => (
                        <tr key={r.routeId}>
                          <td className="py-2 pr-3 font-bold">
                            {r.routeNumber} — {r.routeName}
                          </td>
                          <td className="py-2 pr-3">{r.activeBuses}</td>
                          <td className="py-2 pr-3 font-bold">{r.liveOccupancyPct}%</td>
                          <td className="py-2">{r.recentBoardings}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="overflow-x-auto">
                  <h3 className="text-xs font-bold uppercase text-slate-500 mb-2">Busiest Stops</h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 pr-3">Stop</th>
                        <th className="py-2 pr-3">Route</th>
                        <th className="py-2">Boardings</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {crowdedReport.crowdedStops.map((s: any) => (
                        <tr key={s.stopId}>
                          <td className="py-2 pr-3 font-semibold">{s.stopName}</td>
                          <td className="py-2 pr-3">{s.routeNumber}</td>
                          <td className="py-2 font-bold">{s.boardings}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ROUTES, STOPS & FARES */}
      {tab === "routes" && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateRoute}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-wrap items-end gap-3"
          >
            <div>
              <label className="block text-xs font-semibold mb-1">Route No.</label>
              <input
                type="text"
                placeholder="e.g. 5C"
                value={newRouteNum}
                onChange={(e) => setNewRouteNum(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-semibold mb-1">Route Name</label>
              <input
                type="text"
                placeholder="e.g. Broadway - Taramani"
                value={newRouteName}
                onChange={(e) => setNewRouteName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Color</label>
              <input
                type="color"
                value={newRouteColor}
                onChange={(e) => setNewRouteColor(e.target.value)}
                className="h-9 w-12 rounded-lg cursor-pointer"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Route
            </button>
          </form>

          {(overview?.routes ?? []).map((route) => {
            const fare = fareDrafts[route.id] ?? { baseFare: 10, perStopFare: 5 };
            const stopDraft = stopDrafts[route.id] ?? {
              name: "",
              sequence: route.stops.length + 1,
              lat: "",
              lng: "",
            };

            return (
              <div
                key={route.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <span
                      className="px-2.5 py-0.5 rounded-full text-xs font-bold text-white"
                      style={{ backgroundColor: route.color }}
                    >
                      {route.routeNumber}
                    </span>
                    <h3 className="font-bold text-base">{route.name}</h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <label className="flex items-center gap-1">
                      Base ₹
                      <input
                        type="number"
                        value={fare.baseFare}
                        onChange={(e) =>
                          setFareDrafts((p) => ({
                            ...p,
                            [route.id]: { ...fare, baseFare: Number(e.target.value) },
                          }))
                        }
                        className="w-16 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      Per-stop ₹
                      <input
                        type="number"
                        value={fare.perStopFare}
                        onChange={(e) =>
                          setFareDrafts((p) => ({
                            ...p,
                            [route.id]: { ...fare, perStopFare: Number(e.target.value) },
                          }))
                        }
                        className="w-16 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleSaveFare(route.id)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                    >
                      Save Fare
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2">
                  {route.stops.map((s) => (
                    <div
                      key={s.id}
                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="truncate">
                        <span className="font-bold">#{s.sequence}</span> {s.name}
                        <div className="text-[10px] font-mono text-slate-500">
                          {s.lat.toFixed(4)}, {s.lng.toFixed(4)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteStop(s.id)}
                        aria-label={`Delete ${s.name}`}
                        className="p-1 text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <input
                    type="text"
                    placeholder="New stop name"
                    value={stopDraft.name}
                    onChange={(e) =>
                      setStopDrafts((p) => ({ ...p, [route.id]: { ...stopDraft, name: e.target.value } }))
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <input
                    type="number"
                    placeholder="Seq"
                    value={stopDraft.sequence}
                    onChange={(e) =>
                      setStopDrafts((p) => ({
                        ...p,
                        [route.id]: { ...stopDraft, sequence: Number(e.target.value) },
                      }))
                    }
                    className="w-16 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <input
                    type="text"
                    placeholder="Lat (13.05)"
                    value={stopDraft.lat}
                    onChange={(e) =>
                      setStopDrafts((p) => ({ ...p, [route.id]: { ...stopDraft, lat: e.target.value } }))
                    }
                    className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <input
                    type="text"
                    placeholder="Lng (80.25)"
                    value={stopDraft.lng}
                    onChange={(e) =>
                      setStopDrafts((p) => ({ ...p, [route.id]: { ...stopDraft, lng: e.target.value } }))
                    }
                    className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddStop(route.id)}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-bold"
                  >
                    + Add Stop
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
