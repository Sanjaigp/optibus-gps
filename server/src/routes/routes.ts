import { Router } from "express";
import { prisma } from "../db.js";
import { getRoadPathForStops } from "../services/routeGeometry.js";
import { AppError } from "../utils/http.js";

export const routesRouter = Router();

routesRouter.get("/routes", async (_req, res, next) => {
  try {
    const routes = await prisma.route.findMany({
      orderBy: { routeNumber: "asc" },
      include: {
        fareRule: true,
        stops: { orderBy: { sequence: "asc" } },
      },
    });

    const enriched = await Promise.all(
      routes.map(async (r) => ({
        ...r,
        roadPath: await getRoadPathForStops(r.id, r.stops),
      }))
    );

    res.json({ routes: enriched });
  } catch (err) {
    next(err);
  }
});

routesRouter.get("/routes/:id/stops", async (req, res, next) => {
  try {
    const route = await prisma.route.findUnique({
      where: { id: req.params.id },
      include: {
        fareRule: true,
        stops: { orderBy: { sequence: "asc" } },
      },
    });
    if (!route) {
      throw new AppError(404, "ROUTE_NOT_FOUND", "Route not found");
    }
    const roadPath = await getRoadPathForStops(route.id, route.stops);
    res.json({
      route: {
        id: route.id,
        routeNumber: route.routeNumber,
        name: route.name,
        color: route.color,
        fareRule: route.fareRule,
        roadPath,
      },
      stops: route.stops,
    });
  } catch (err) {
    next(err);
  }
});
