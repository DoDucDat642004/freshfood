import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_OPTIONAL_KEY } from 'src/common/decorators/optional-auth.decorator';
import { PERMISSIONS_KEY } from 'src/common/decorators/permissions.decorator';
import { Permission } from 'src/roles/dtos/create-role.dto';
import { UsersService } from 'src/users/users.service';

@Injectable()
export class AuthorizationGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private usersService: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const userId = request.userId || request.user?.userId;

    const routePermissions: Permission[] = this.reflector.getAllAndOverride(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    const isOptional = this.reflector.getAllAndOverride<boolean>(
      IS_OPTIONAL_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Public/optional-auth endpoints or routes without @Permissions do not require RBAC checks.
    if (!routePermissions || routePermissions.length === 0 || isOptional) {
      return true;
    }

    if (!userId) {
      throw new UnauthorizedException('Vui lòng đăng nhập');
    }

    try {
      const userPermissions =
        (await this.usersService.getUserPermissions(userId)) || [];

      for (const routePermission of routePermissions) {
        const userPermission = userPermissions.find(
          (perm: Permission) => perm.resource === routePermission.resource,
        );

        if (!userPermission) {
          throw new ForbiddenException(
            'Bạn không có quyền truy cập tài nguyên này',
          );
        }

        const allActionsAvailable = routePermission.actions.every(
          (requiredAction) => userPermission.actions.includes(requiredAction),
        );

        if (!allActionsAvailable) {
          throw new ForbiddenException(
            'Bạn không đủ quyền thực hiện hành động này',
          );
        }
      }
    } catch (e: unknown) {
      if (e instanceof ForbiddenException || e instanceof UnauthorizedException) {
        throw e;
      }
      const message =
        e instanceof Error && e.message ? e.message : 'Forbidden resource';
      throw new ForbiddenException(message);
    }

    return true;
  }
}
