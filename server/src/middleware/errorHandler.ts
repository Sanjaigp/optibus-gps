import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/http.js";

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: err.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; "),
      code: "VALIDATION_ERROR",
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
  }

  if (err && typeof err === "object" && "code" in err) {
    const prismaCode = (err as { code?: string }).code;
    if (prismaCode === "P2002") {
      return res.status(409).json({
        error: "Resource already exists",
        code: "CONFLICT",
      });
    }
    if (prismaCode === "P2025") {
      return res.status(404).json({
        error: "Resource not found",
        code: "NOT_FOUND",
      });
    }
  }

  console.error("[Server Error]", err);
  return res.status(500).json({
    error: "Internal server error",
    code: "INTERNAL_ERROR",
  });
}
