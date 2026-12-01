import { client } from "./generated/client.gen.js";
import type { Problem } from "./generated/types.gen.js";

export * from "./generated/index.js";
export { client } from "./generated/client.gen.js";
export type { Client, Config, Options as RequestOptions } from "./generated/client/index.js";

/** Code used when the error response has no usable problem document. */
export const UNKNOWN_CODE = "UNKNOWN";

/** An RFC 9457 problem returned by the API (or a non-2xx response without one). */
export class ApiError extends Error {
  /** HTTP status of the response. */
  readonly status: number;
  /** Stable machine-readable code. `"UNKNOWN"` when the body is not a problem document. */
  readonly code: string;
  readonly title: string | undefined;
  readonly detail: string | undefined;
  readonly type: string | undefined;
  readonly requestId: string | undefined;
  /** The whole problem document as received (empty object if there was none). */
  readonly problem: Partial<Problem> & Record<string, unknown>;
  /** Seconds from the `Retry-After` header, when present. */
  readonly retryAfter: number | undefined;

  constructor(
    problem: Partial<Problem> & Record<string, unknown>,
    status: number,
    retryAfter?: number,
  ) {
    const code = typeof problem.code === "string" ? problem.code : UNKNOWN_CODE;
    const title = typeof problem.title === "string" ? problem.title : undefined;
    const detail = typeof problem.detail === "string" ? problem.detail : undefined;
    super(`${status} ${code}${detail ?? title ? `: ${detail ?? title}` : ""}`);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.title = title;
    this.detail = detail;
    this.type = typeof problem.type === "string" ? problem.type : undefined;
    this.requestId = typeof problem.requestId === "string" ? problem.requestId : undefined;
    this.problem = problem;
    this.retryAfter = retryAfter;
  }
}

/** `MISSING_IN_PERIOD`: nothing to answer in the requested period. */
export class MissingInPeriodError extends ApiError {
  /** Ids of the entities with no data in the period. */
  readonly missing: Array<string | number>;

  constructor(
    problem: Partial<Problem> & Record<string, unknown>,
    status: number,
    retryAfter?: number,
  ) {
    super(problem, status, retryAfter);
    this.name = "MissingInPeriodError";
    this.missing = Array.isArray(problem.missing) ? problem.missing : [];
  }
}

/** Builds the right error for a failed response. */
export function toApiError(body: unknown, response: Response): ApiError {
  const problem =
    body !== null && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const header = response.headers.get("Retry-After");
  const seconds = header === null || header.trim() === "" ? NaN : Number(header);
  const retryAfter = Number.isFinite(seconds) ? seconds : undefined;
  return problem.code === "MISSING_IN_PERIOD"
    ? new MissingInPeriodError(problem, response.status, retryAfter)
    : new ApiError(problem, response.status, retryAfter);
}

// With the generated client, a non-2xx response reaches the error interceptors
// as the parsed JSON body (or the raw text when it is not JSON). The value
// returned here is what is thrown (throwOnError) or returned as `error`.
// Network errors (no response) are left untouched.
client.interceptors.error.use((error, response) =>
  response && !response.ok && !(error instanceof ApiError)
    ? toApiError(error, response)
    : error,
);
