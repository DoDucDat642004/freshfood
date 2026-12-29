export interface AuthenticatedActor {
  userId?: string;
  email?: string;
  role?: string | { name?: string };
}

export interface AuthenticatedRequest {
  userId?: string;
  user?: AuthenticatedActor;
  ip?: string;
  socket?: { remoteAddress?: string };
  headers?: Record<string, string | string[] | undefined>;
  params?: Record<string, string | undefined>;
  body?: unknown;
}

export function extractErrorMessage(
  err: unknown,
  fallback = 'Unknown error',
): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return fallback;
}
