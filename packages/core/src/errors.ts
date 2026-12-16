export type ErrorCode = "unauthenticated" | "forbidden" | "not_found" | "validation" | "conflict" | "rate_limited" | "unavailable";

const STATUS: Record<ErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  validation: 400,
  conflict: 409,
  rate_limited: 429,
  unavailable: 503,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}

export const forbidden = (msg = "You do not have permission to perform this action") => new AppError("forbidden", msg);
export const notFound = (what = "Resource") => new AppError("not_found", `${what} not found`);
