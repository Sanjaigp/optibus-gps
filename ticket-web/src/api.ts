export const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

let simulatedOffline = false;

export function setSimulatedOffline(offline: boolean) {
  simulatedOffline = offline;
}

export function isSimulatedOffline() {
  return simulatedOffline;
}

export class NetworkError extends Error {
  constructor(message = "Network unavailable") {
    super(message);
    this.name = "NetworkError";
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  if (simulatedOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
    throw new NetworkError("Device is offline");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new NetworkError("Server unreachable");
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}
