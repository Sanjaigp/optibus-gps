# OptiBus REST & WebSocket API Reference

Base URL: `http://localhost:4000` (all JSON)

Error response format:
```json
{
  "error": "Human readable message",
  "code": "MACHINE_ERROR_CODE"
}
```

---

## 1. ESP32 GPS Telemetry

### `POST /api/gps`
Headers:
- `x-api-key: <bus API key>`

Body:
```json
{
  "busNumber": "TN-09-1234",
  "lat": 13.0827,
  "lng": 80.2707,
  "speedKmh": 42.5,
  "heading": 90,
  "fix": true
}
```
Behavior:
- Extracts client IP (`x-forwarded-for` or socket IP) into `Device.ipAddress` (`type = "gps"`) and updates `lastSeenAt`.
- Rejects out-of-range coordinates (`400 INVALID_COORDINATES`).
- Rejects `fix: false` (`422 NO_GPS_FIX`) while retaining the last valid `Location`, setting `gpsFix = false`, and broadcasting `bus:update`.
- When `fix: true`, saves `Location`, updates active trip stop progression (`lastPassedSequence` if within 60 m of an upcoming stop), recalculates occupancy & ETA, and emits `bus:update`.

---

## 2. Authentication

### `POST /api/auth/login` (Conductor)
Body: `{ "busNumber": "TN-09-1234", "pin": "1234" }`  
Returns `12h` JWT + conductor profile, and records the ticket machine IP/lastSeenAt.

### `POST /api/auth/admin/login` (Admin)
Body: `{ "email": "admin@optibus.gov", "password": "Admin@1234" }`  
Returns `12h` Admin JWT.

---

## 3. Ticket Web Endpoints (Conductor Bearer JWT)

All endpoints below update `Device` (`type = "ticket"`) with the request IP and `lastSeenAt`.

### `GET /api/routes`
Returns all routes with `fareRule` and ordered `stops`.

### `GET /api/routes/:id/stops`
Returns route metadata and ordered stops.

### `GET /api/trips/active`
Returns the bus's active trip (if any) and latest `bus` live card.

### `POST /api/trips/start`
Body: `{ "routeId": "...", "direction": "outbound" | "inbound" }`  
Starts a new trip (closing any prior active trip on the same bus) and emits `trip:started` + `bus:update`.

### `POST /api/trips/end`
Ends the active trip, emits `trip:ended` + `bus:update`, and returns `{ trip, summary: { tickets, passengers, revenue }, bus }`.

### `POST /api/tickets`
Body:
```json
{
  "tripId": "...",
  "fromStopId": "...",
  "toStopId": "...",
  "passengerCount": 2,
  "fare": 30,
  "isPass": false,
  "clientId": "550e8400-e29b-41d4-a716-446655440000"
}
```
Idempotent by `clientId` UUID. Pass holders (`isPass: true`) enforce `fare = 0` server-side.

### `POST /api/tickets/bulk`
Accepts an array of ticket payloads (or `{ "tickets": [...] }`) from the IndexedDB offline queue. Idempotent per `clientId`.

### `POST /api/dropoff`
Body: `{ "tripId": "...", "count": 2, "stopId": "..." }`  
Records a manual drop-off correction and emits `bus:update`.

---

## 4. Dashboard & Reporting Endpoints

### `GET /api/buses/live`
Returns `{ buses: LiveBusCard[] }` with:
`{ busId, busNumber, routeNumber, routeName, lat, lng, speedKmh, passengers, capacity, overCapacity, nextStop, etaSeconds, gpsOnline, ticketOnline, gpsFix, gpsIp, ticketIp, lastSeen }`.

### `GET /api/buses/approaching?routeId=&stopId=`
Returns buses on `routeId` that have not yet passed `stopId`, sorted by `etaToStopSeconds`, with `seatsAvailable`.

### `GET /api/buses/:id/history?date=YYYY-MM-DD`
Returns recorded `Location` points and `trips` for path replay.

### `GET /api/reports/daily?date=YYYY-MM-DD`
Returns `{ date, totals: { tickets, passengers, revenue }, byRoute, byBus }`.

### `GET /api/reports/crowded`
Returns `{ crowdedRoutes, crowdedStops }`.

---

## 5. Admin Endpoints (Admin Bearer JWT)

- `GET /api/admin/overview` — Buses, routes, fares, device IPs/online states, conductors
- `POST /api/admin/buses` — Create bus & generate API key
- `PATCH /api/admin/buses/:id` — Update bus capacity/status/number
- `POST /api/admin/buses/:id/regenerate-key` — Rotate bus API key
- `POST /api/admin/routes` — Create route + fare rule
- `PATCH /api/admin/routes/:id` — Update route & fare table (`baseFare`, `perStopFare`)
- `POST /api/admin/routes/:id/stops` — Add stop
- `PATCH /api/admin/stops/:id` — Edit stop
- `DELETE /api/admin/stops/:id` — Delete stop
- `POST /api/admin/conductors` — Create conductor

---

## 6. Socket.IO Events

Server broadcasts on `/` namespace:
- `bus:update` — Full `LiveBusCard` payload
- `bus:offline` — `{ busId, busNumber, gpsOnline, ticketOnline, card }` when GPS (>15 s) or Ticket (>120 s) transitions offline
- `trip:started` — `{ tripId, busId, busNumber, routeId, direction }`
- `trip:ended` — `{ tripId, busId, busNumber, summary }`
