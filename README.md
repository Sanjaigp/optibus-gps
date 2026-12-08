# OptiBus — Smart Government Bus Tracking System

OptiBus unifies **live ESP32 NEO-6M GPS telemetry** and **conductor handheld ETM ticketing** into one real-time transit operations platform.

## Architecture

| App / Folder | Port | Purpose |
|---|---|---|
| `server/` | `4000` | Node.js 20, Express, Socket.IO, Prisma (SQLite/PostgreSQL), Zod |
| `dashboard/` | `5173` | OptiBus Live Map, Passenger Finder & Admin Console (React, Vite, Tailwind, Leaflet, Recharts) |
| `ticket-web/` | `5174` | Mobile-first Conductor PWA with IndexedDB offline queue & 58mm receipt print |
| `simulator/` | — | Simulates 5 buses across 2 Chennai routes (`21G`, `27B`) calling public APIs |
| `firmware/` | — | `esp32_gps.ino` firmware for ESP32 + NEO-6M GPS module |
| `docs/API.md` | — | Full REST and Socket.IO API reference |

---

## Quick Start

### 1. Install dependencies & initialize database
```bash
cd optibus
cp .env.example .env
npm install
npm run db:setup
```
`npm run db:setup` generates the Prisma client, pushes the schema to SQLite (`server/prisma/dev.db`), and seeds:
- **1 Admin**
- **2 Chennai Routes** (`21G` Broadway–Tambaram, `27B` CMBT–Anna Square) with **8 stops each** and fare rules
- **5 Buses** (`TN-09-1234`, `TN-01-2102`, `TN-01-2103`, `TN-09-2701`, `TN-09-2702`)
- **5 Conductors**

### 2. Start everything in one command
```bash
npm run dev
```
This launches:
- **Server**: http://localhost:4000
- **OptiBus Dashboard**: http://localhost:5173
- **Ticket Web (PWA)**: http://localhost:5174

### 3. Run the 5-bus simulator (in a second terminal)
```bash
npm run simulate
```

### 4. Run unit tests
```bash
npm test
```

---

## Demo Credentials

### Admin Console (`http://localhost:5173` -> Admin tab)
- **Email:** `admin@optibus.gov`
- **Password:** `Admin@1234`

### Ticket Web (`http://localhost:5174`)
- **Bus Numbers:** `TN-09-1234`, `TN-01-2102`, `TN-01-2103`, `TN-09-2701`, `TN-09-2702`
- **PIN:** `1234`

### Seeded ESP32 Bus API Keys
| Bus Number | API Key |
|---|---|
| `TN-09-1234` | `optibus-key-1234` |
| `TN-01-2102` | `optibus-key-2102` |
| `TN-01-2103` | `optibus-key-2103` |
| `TN-09-2701` | `optibus-key-2701` |
| `TN-09-2702` | `optibus-key-2702` |

---

## Connecting a Real ESP32 + NEO-6M GPS Unit

1. **Wire the NEO-6M to the ESP32 UART2 pins:**
   - NEO-6M `TX` -> ESP32 `GPIO16` (RX2)
   - NEO-6M `RX` -> ESP32 `GPIO17` (TX2)
   - NEO-6M `VCC` -> `3.3V` (or `5V` depending on breakout regulator)
   - NEO-6M `GND` -> `GND`
2. **Open `firmware/esp32_gps.ino`** in Arduino IDE or PlatformIO and install **TinyGPSPlus**.
3. **Configure credentials** at the top of `esp32_gps.ino`:
   - `WIFI_SSID` / `WIFI_PASSWORD`
   - `SERVER_URL` (`https://<your-domain>/api/gps`)
   - `BUS_NUMBER` (e.g. `"TN-09-1234"`)
   - `BUS_API_KEY` (generated in **Admin -> Fleet & Devices -> Rotate Key**)
   - `ROOT_CA_PEM` (your HTTPS server root certificate)
4. **Flash to ESP32.** Every 3 seconds, the device sends `{ busNumber, lat, lng, speedKmh, heading, fix }` over HTTPS with `x-api-key`. When cellular/Wi-Fi drops, up to 100 points are buffered in RAM and flushed in order on reconnect.

---

## Switching from SQLite to PostgreSQL

1. In `server/prisma/schema.prisma`, change `provider = "sqlite"` to `provider = "postgresql"`.
2. Update `DATABASE_URL` in `.env` to your PostgreSQL connection string (`postgresql://user:pass@host:5432/optibus`).
3. Run:
   ```bash
   npm run db:setup
   ```
