import type { ErrorHandler, NotFoundHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";

// Error codes from docs/api.md.
export type ErrorCode =
  | "unauthorized"
  | "guest_ended"
  | "not_let_in"
  | "forbidden"
  | "age_needed"
  | "too_young"
  | "privacy_changed"
  | "not_found"
  | "changed"
  | "exists"
  | "busy"
  | "invalid_request"
  | "unknown_collection"
  | "doc_too_large"
  | "quota_exceeded"
  | "rate_limited"
  | "build_failed"
  | "conflict"
  | "missing_key" | "missing_secret"
  | "too_large"
  | "no_server"
  | "server_failed"
  | "service_unreachable";

export class ApiError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: ErrorCode,
    message: string,
    readonly details?: string[],
    /** Extra machine-readable fields merged into the error object (e.g. the newer version on a conflict). */
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const unauthorized = (message = "Sign in required") => new ApiError(401, "unauthorized", message);
export const forbidden = (message = "Not allowed") => new ApiError(403, "forbidden", message);
export const notFound = (message = "Not found") => new ApiError(404, "not_found", message);
export const invalid = (message: string, details?: string[]) => new ApiError(400, "invalid_request", message, details);
export const conflict = (message: string) => new ApiError(409, "conflict", message);

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw invalid(z.prettifyError(result.error));
  return result.data;
}

export async function parseJson<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw invalid("Body must be JSON");
  }
  return parse(schema, body);
}

export const onError: ErrorHandler = (err, c) => {
  if (err instanceof ApiError) {
    return c.json({ error: { code: err.code, message: err.message, ...(err.details && { details: err.details }), ...err.extra } }, err.status);
  }
  console.error(err);
  return c.json({ error: { code: "internal", message: "Something went wrong" } }, 500);
};

export const onNotFound: NotFoundHandler = (c) =>
  c.json({ error: { code: "not_found", message: `No route for ${c.req.method} ${c.req.path}` } }, 404);
