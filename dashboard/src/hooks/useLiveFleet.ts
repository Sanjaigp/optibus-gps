import { useCallback, useEffect, useState } from "react";
import { io } from "socket.io-client";
import { apiFetch, SOCKET_URL } from "../api";
import type { LiveBusCard, RouteInfo } from "../types";

export function useLiveFleet() {
  const [buses, setBuses] = useState<LiveBusCard[]>([]);
  const [routes, setRoutes] = useState<RouteInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [busRes, routeRes] = await Promise.all([
        apiFetch<{ buses: LiveBusCard[] }>("/api/buses/live"),
        apiFetch<{ routes: RouteInfo[] }>("/api/routes"),
      ]);
      setBuses(busRes.buses);
      setRoutes(routeRes.routes);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load live fleet");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();

    const socket = io(SOCKET_URL, {
      transports: ["websocket", "polling"],
    });

    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));

    const upsertBus = (card: LiveBusCard) => {
      setBuses((prev) => {
        const idx = prev.findIndex((b) => b.busId === card.busId);
        if (idx === -1) return [...prev, card];
        const next = [...prev];
        next[idx] = card;
        return next;
      });
    };

    socket.on("bus:update", upsertBus);
    socket.on("bus:offline", (payload: { card?: LiveBusCard }) => {
      if (payload?.card) upsertBus(payload.card);
    });
    socket.on("trip:started", () => refresh());
    socket.on("trip:ended", () => refresh());

    return () => {
      socket.disconnect();
    };
  }, [refresh]);

  return { buses, routes, loading, error, connected, refresh };
}
