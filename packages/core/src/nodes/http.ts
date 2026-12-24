import { z } from "zod";
import type { NodeDefinition } from "./types.js";

/** HTTP methods the HTTP request node can send. */
export const httpMethods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export type HttpMethod = typeof httpMethods[number];

/**
 * Sends one HTTP request from the runner and returns the response. The URL, headers and body are
 * configured as node inputs (literal text or `{{ … }}` expressions), so an upstream ticket, prompt
 * or API response can supply any part of the request.
 */
export const httpRequestNode = {
  kind: "http.request",
  label: "HTTP request",
  group: "execution",
  icon: "globe",
  accent: "cyan",
  hint: "Sends an HTTP request and returns the status, headers and response body.",
  inputs: ["url", "headers", "body"],
  requiredInputs: ["url"],
  outputs: ["status", "statusText", "ok", "headers", "body", "truncated"],
  portType: (_node, port) => port === "status" ? "number"
    : port === "ok" || port === "truncated" ? "boolean"
      : port === "headers" ? "json" : undefined,
  config: {
    method: z.enum(httpMethods).optional(),
    timeoutSeconds: z.number().int().min(1).max(900).optional(),
    maxOutputBytes: z.number().int().min(256).max(10_000_000).optional(),
    /** Whether 4xx/5xx responses fail the step; defaults to true. */
    failOnError: z.boolean().optional(),
    /** Follow redirects automatically; defaults to true. */
    followRedirects: z.boolean().optional(),
  },
} satisfies NodeDefinition;
