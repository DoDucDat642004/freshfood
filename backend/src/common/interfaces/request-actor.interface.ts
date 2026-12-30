import { Types } from 'mongoose';

export interface RequestActor {
  userId?: string;
  _id?: string | Types.ObjectId;
  sub?: string;
  email?: string;
  name?: string;
  role?: string | { _id?: string; name?: string; permissions?: unknown[] };
  roleId?: string | Types.ObjectId | { _id?: string; name?: string; permissions?: unknown[] };
}

export interface AuthenticatedRequest {
  user?: RequestActor;
  userId?: string;
  ip?: string;
  socket?: { remoteAddress?: string };
  headers?: Record<string, string | string[] | undefined>;
  params?: Record<string, string | undefined>;
  body?: unknown;
}

export type OptionalAuthenticatedRequest = AuthenticatedRequest;

export function getRequestUserId(req?: AuthenticatedRequest): string {
  return req?.userId ?? req?.user?.userId ?? '';
}

export function getRequestActor(req?: AuthenticatedRequest): RequestActor {
  if (req?.user) {
    return req.user;
  }
  return { userId: req?.userId };
}

export function isMongoDuplicateKeyError(
  err: unknown,
): err is { code: number; message?: string } {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  );
}

export function getErrorCodeAndMessage(err: unknown): {
  code?: number;
  message: string;
} {
  if (typeof err === 'object' && err !== null) {
    const code =
      'code' in err && typeof (err as { code?: unknown }).code === 'number'
        ? (err as { code: number }).code
        : undefined;
    const message =
      'message' in err &&
      typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message
        : '';
    return { code, message };
  }
  return { message: typeof err === 'string' ? err : '' };
}
