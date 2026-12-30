import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { tap, map } from 'rxjs/operators';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { AUDIT_KEY } from '../decorators/audit.decorator';
import {
  AuthenticatedRequest,
  extractErrorMessage,
} from '../types/authenticated-request';

const SENSITIVE_AUDIT_KEYS = new Set([
  'password',
  'oldpassword',
  'newpassword',
  'confirmpassword',
  'token',
  'accesstoken',
  'access_token',
  'refreshtoken',
  'refresh_token',
  'resettoken',
  'secret',
  'otp',
]);

interface HexOrPlainObject {
  toHexString?: () => string;
  toObject?: () => Record<string, unknown>;
}

function redactAuditPayload(
  value: unknown,
  seen = new WeakSet<object>(),
): unknown {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value;
  }
  const obj = value as HexOrPlainObject;
  if (typeof obj.toHexString === 'function') {
    return value;
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  const plain =
    typeof obj.toObject === 'function' ? obj.toObject() : (value as object);

  if (Array.isArray(plain)) {
    return plain.map((item) => redactAuditPayload(item, seen));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(plain)) {
    sanitized[key] = SENSITIVE_AUDIT_KEYS.has(key.toLowerCase())
      ? '[REDACTED]'
      : redactAuditPayload(val, seen);
  }
  return sanitized;
}

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const auditInfo = this.reflector.get(AUDIT_KEY, context.getHandler());
    if (!auditInfo) {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    let user = req.user;
    const ip = req.ip || req.socket?.remoteAddress;
    const rawUa = req.headers?.['user-agent'];
    const userAgent = Array.isArray(rawUa) ? rawUa[0] : rawUa;
    const paramId = req.params?.id || req.params?._id;

    return next.handle().pipe(
      tap(async (response) => {
        try {
          if (!response && auditInfo.action !== 'DELETE') return;

          let resourceId = response?._id || paramId;
          if (!user && response && (response._id || response.userId)) {
            user = { userId: response._id || response.userId };
            if (!resourceId) resourceId = user.userId;
          }

          let oldValue: unknown = null;
          let newValue: unknown = null;

          if (auditInfo.action === 'UPDATE') {
            if (response?.oldData || response?.newData) {
              oldValue = response.oldData;
              newValue = response.newData;

              if (response.newData && response.newData._id) {
                resourceId = response.newData._id;
                if (!user) user = { userId: String(resourceId) };
              }
            } else {
              newValue = response;
              oldValue = req.body;
            }
          } else if (auditInfo.action === 'CREATE') {
            newValue = response;
            resourceId = response?._id;
          } else if (auditInfo.action === 'DELETE') {
            oldValue = response;
            resourceId = response?._id;
          }

          const performedBy = user ? user.userId : null;
          if (performedBy && resourceId) {
            await this.auditLogsService.log({
              action: auditInfo.action,
              resource: auditInfo.resource,
              resourceId,
              performedBy,
              oldValue: redactAuditPayload(oldValue) as Record<string, unknown> | undefined,
              newValue: redactAuditPayload(newValue) as Record<string, unknown> | undefined,
              ip,
              userAgent,
            });
          }
        } catch (err: unknown) {
          this.logger.error(`Audit Log Error: ${extractErrorMessage(err)}`);
        }
      }),
      map((response) => {
        if (response && response.oldData && response.newData) {
          return response.newData || response;
        }
        if (response && typeof response === 'object') {
          delete response.oldData;
          delete response.newData;
        }
        return response;
      }),
    );
  }
}
