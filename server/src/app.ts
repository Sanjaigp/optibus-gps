import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { adminRouter } from "./routes/admin.js";
import { authRouter } from "./routes/auth.js";
import { busesRouter } from "./routes/buses.js";
import { gpsRouter } from "./routes/gps.js";
import { reportsRouter } from "./routes/reports.js";
import { routesRouter } from "./routes/routes.js";
import { ticketsRouter } from "./routes/tickets.js";
import { tripsRouter } from "./routes/trips.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));

  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many login attempts, please try again shortly", code: "RATE_LIMITED" },
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 1000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Rate limit exceeded", code: "RATE_LIMITED" },
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "optibus-server", timestamp: new Date().toISOString() });
  });

  app.use("/api/auth", authLimiter);
  app.use("/api", apiLimiter);

  app.use("/api", gpsRouter);
  app.use("/api", authRouter);
  app.use("/api", routesRouter);
  app.use("/api", tripsRouter);
  app.use("/api", ticketsRouter);
  app.use("/api", busesRouter);
  app.use("/api", reportsRouter);
  app.use("/api", adminRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: "Endpoint not found", code: "NOT_FOUND" });
  });

  app.use(errorHandler);
  return app;
}
