# OptiBus Smart Bus Tracking System — Implementation Plan

## Workspace Layout
All project files will live in `optibus/` at `c:\Users\sanja\OneDrive\Desktop\App\optibus`:

```text
optibus/
├── package.json              # npm workspaces + root dev/simulate/test/build scripts
├── .env.example              # Shared environment template
├── README.md                 # Setup, running, credentials, and ESP32 hardware guide
├── docs/
│   └── API.md                # Full REST & Socket.IO API reference
├── firmware/
│   └── esp32_gps.ino         # ESP32 + NEO-6M TinyGPS++ HTTPS client with 100-point buffer
├── server/                   # Node.js 20, Express, Socket.IO, TypeScript, Prisma, Zod
│   ├── prisma/
│   │   └── schema.prisma     # SQLite dev schema (PostgreSQL-compatible model definitions)
│   ├── src/
│   │   ├── config/           # Env, security, rate limiting, CORS
│   │   ├── middleware/       # Auth (Bus API key, Conductor JWT, Admin JWT), error handler
│   │   ├── routes/           # gps, auth, routes, trips, tickets, buses, reports, admin
│   │   ├── services/         # geo, occupancy, eta, deviceStatus, liveState
│   │   ├── sockets/          # Socket.IO setup and offline monitor loop
│   │   ├── tests/            # Vitest unit tests (occupancy, ETA, idempotency, device status)
│   │   ├── seed.ts           # Seed 1 admin, 5 buses, 2 Chennai routes (8 stops each), conductors, fares
│   │   └── index.ts
├── dashboard/                # React + Vite + TS + Tailwind + Leaflet + Recharts
│   └── src/
│       ├── components/       # MapView (animated bus markers), BusCard, PassengerView, AdminView
│       ├── hooks/            # Socket.IO live store, theme toggle
│       └── App.tsx
├── ticket-web/               # Mobile-first Conductor PWA (IndexedDB offline queue + 58mm print)
│   ├── public/               # PWA manifest, icons, service worker
│   └── src/
│       ├── db/               # IndexedDB offline queue (idb)
│       ├── components/       # Login, StartTrip, TicketScreen, ReceiptModal, DropOffModal, TripSummary
│       └── App.tsx
└── simulator/                # 5 buses on 2 Chennai routes calling public /api/gps and /api/tickets
```

## Key Technical Decisions
1. **Database & Portability**: Prisma ORM configured for SQLite (`file:./dev.db`) locally with standard scalar/relation types so switching to PostgreSQL only requires changing `DATABASE_URL` and `provider = "postgresql"`.
2. **Server-Side Source of Truth**:
   - **Stop progression**: Haversine distance checks against stops in trip direction (`outbound` ascending, `inbound` descending); within `60 m` updates `Trip.lastPassedSequence`.
   - **Passengers on board**: Sum of `Ticket.passengerCount` for active trip tickets whose destination stop sequence has not yet been passed, minus `DropOff.count` corrections, clamped `>= 0`. Flags over-capacity when `> Bus.capacity`.
   - **ETA**: Distance along route to next stop divided by `max(speedKmh, 15)`.
   - **Device Status**: GPS online if `lastSeenAt` within `15 s`; Ticket machine online if `lastSeenAt` within `120 s`. Request IP captured from `x-forwarded-for` or socket remote address.
   - **Idempotency**: `Ticket.clientId` unique constraint ensures `/api/tickets` and `/api/tickets/bulk` never duplicate offline-queued tickets.
3. **Real-Time Pipeline**: Every GPS update, ticket, drop-off, or trip event recalculates the bus's live snapshot and emits `bus:update` via Socket.IO so the OptiBus Dashboard reflects changes in under 2 seconds.
4. **Verification**: Run Vitest unit tests, start `npm run dev` + `npm run simulate`, and verify all acceptance criteria in a headless/live browser against running services.
