import { Bus, Map as MapIcon, Moon, Search, Shield, Sun, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AdminView } from "./components/AdminView";
import { BusCard } from "./components/BusCard";
import { LiveMap } from "./components/LiveMap";
import { PassengerView } from "./components/PassengerView";
import { useLiveFleet } from "./hooks/useLiveFleet";

type ActiveTab = "map" | "passenger" | "admin";

export function App() {
  const { buses, routes, loading, error, connected, refresh } = useLiveFleet();
  const [activeTab, setActiveTab] = useState<ActiveTab>("map");
  const [selectedBusId, setSelectedBusId] = useState<string | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("optibus_theme") === "dark");

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    localStorage.setItem("optibus_theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  const filteredBuses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return buses.filter((b) => {
      if (selectedRouteId !== "all" && b.routeId !== selectedRouteId) return false;
      if (!q) return true;
      return (
        b.busNumber.toLowerCase().includes(q) ||
        (b.routeNumber ?? "").toLowerCase().includes(q) ||
        (b.routeName ?? "").toLowerCase().includes(q) ||
        (b.nextStop?.name ?? "").toLowerCase().includes(q)
      );
    });
  }, [buses, selectedRouteId, searchQuery]);

  const selectedBus = useMemo(
    () => buses.find((b) => b.busId === selectedBusId) ?? null,
    [buses, selectedBusId]
  );

  function handleTrackBus(busId: string) {
    setSelectedBusId(busId);
    setActiveTab("map");
    setFocusTrigger((n) => n + 1);
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 h-16 px-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
            <Bus className="w-5 h-5" />
          </div>
          <div>
            <div className="font-extrabold text-base tracking-tight leading-none">OptiBus</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  connected ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {connected ? "Live Stream" : "Reconnecting"}
            </div>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("map")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === "map"
                ? "bg-blue-600 text-white"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <MapIcon className="w-4 h-4" />
            <span className="hidden sm:inline">Live Map</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("passenger")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === "passenger"
                ? "bg-blue-600 text-white"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <Users className="w-4 h-4" />
            <span className="hidden sm:inline">Passenger</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("admin")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === "admin"
                ? "bg-blue-600 text-white"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <Shield className="w-4 h-4" />
            <span className="hidden sm:inline">Admin</span>
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? "Switch to light theme" : "Switch to dark theme"}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 relative">
        {activeTab === "map" && (
          <div className="relative w-full h-[calc(100vh-4rem)]">
            {/* Search & Route Filter Overlay */}
            <div className="absolute top-3 left-3 right-3 md:right-auto md:max-w-xl z-20 flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search bus, route, or next stop..."
                  aria-label="Search buses"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-md text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-xl p-1 shadow-md">
                <button
                  type="button"
                  onClick={() => setSelectedRouteId("all")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                    selectedRouteId === "all"
                      ? "bg-slate-900 text-white dark:bg-blue-600"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  All ({buses.length})
                </button>
                {routes.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedRouteId(r.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap flex items-center gap-1.5 ${
                      selectedRouteId === r.id
                        ? "text-white"
                        : "text-slate-700 dark:text-slate-300"
                    }`}
                    style={
                      selectedRouteId === r.id ? { backgroundColor: r.color } : undefined
                    }
                  >
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: selectedRouteId === r.id ? "#fff" : r.color }}
                    />
                    {r.routeNumber}
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <div className="absolute top-20 left-3 z-20 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold shadow-lg">
                {error}
              </div>
            )}

            {loading ? (
              <div className="w-full h-full flex items-center justify-center text-sm text-slate-500">
                Loading OptiBus live map...
              </div>
            ) : (
              <LiveMap
                buses={filteredBuses}
                routes={routes}
                selectedBusId={selectedBusId}
                selectedRouteId={selectedRouteId}
                onSelectBus={(id) => setSelectedBusId(id)}
                focusTrigger={focusTrigger}
              />
            )}

            {selectedBus && (
              <BusCard bus={selectedBus} onClose={() => setSelectedBusId(null)} />
            )}
          </div>
        )}

        {activeTab === "passenger" && (
          <PassengerView routes={routes} liveBuses={buses} onTrackBus={handleTrackBus} />
        )}

        {activeTab === "admin" && (
          <AdminView liveBuses={buses} onRoutesChanged={refresh} />
        )}
      </main>
    </div>
  );
}

export default App;
