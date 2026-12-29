import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { Reflector } from '@nestjs/core';
import { IS_OPTIONAL_KEY } from 'src/common/decorators/optional-auth.decorator';

@Injectable()
export class AuthenticationGuard implements CanActivate {
  constructor(
    private jwtService: JwtService,
    private reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const token = this.extractTokenFromHeader(request);
    const isOptional = this.reflector.getAllAndOverride<boolean>(
      IS_OPTIONAL_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!token) {
      if (isOptional) {
        return true;
      }
      throw new UnauthorizedException('Vui lòng đăng nhập (Token missing)');
    }

    const secret = process.env.JWT_SECRET?.trim();
    if (!secret) {
      Logger.error('JWT_SECRET environment variable is not configured');
      throw new UnauthorizedException('Cấu hình xác thực chưa sẵn sàng');
    }

    try {
      const payload = this.jwtService.verify(token, { secret });
      request['user'] = {
        userId: payload.userId,
        email: payload.email,
        role: payload.role,
      };
      request['userId'] = payload.userId;
      return true;
    } catch (e: unknown) {
      if (isOptional) {
        return true;
      }
      const message =
        e instanceof Error && e.message ? e.message : 'Verification failed';
      Logger.error(`Auth Error: ${message}`);
      throw new UnauthorizedException('Invalid Token: Verification failed');
    }
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const authHeader = request.headers.authorization;
    if (!authHeader) return undefined;
    const [scheme, token] = authHeader.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) return undefined;
    return token;
  }
}
