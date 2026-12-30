import {
  getRequestActor,
  getRequestUserId,
  type AuthenticatedRequest,
} from 'src/common/interfaces/request-actor.interface';
import {
  Controller,
  Get,
  Put,
  Param,
  Body,
  UseGuards,
  Post,
  Req,
  Delete,
  Query,
  DefaultValuePipe,
  ParseIntPipe,
  ParseBoolPipe,
  UseInterceptors,
  Patch,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { AuthenticationGuard } from '../guards/authentication.guard';
import { AuthorizationGuard } from '../guards/authorization.guard';
import { Permissions } from '../common/decorators/permissions.decorator';
import { Resource } from 'src/roles/enums/resource.enum';
import { Action } from 'src/roles/enums/action.enum';
import { UpdateProfileDto } from './dtos/update-profile.dto';
import { AdminUpdateUserDto, CreateStaffDto } from './dtos/admin-user.dto';
import { AuditInterceptor } from 'src/common/interceptors/audit.interceptor';
import { Audit } from 'src/common/decorators/audit.decorator';

@Controller('users')
@UseGuards(AuthenticationGuard)
@UseInterceptors(AuditInterceptor)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.users, actions: [Action.read] }])
  findAll() {
    return this.usersService.findAll();
  }

  @Post('staff')
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.users, actions: [Action.create] }])
  @Audit(Resource.users, Action.create)
  createStaff(@Body() body: CreateStaffDto, @Req() req: AuthenticatedRequest) {
    return this.usersService.createStaff({ ...body }, getRequestActor(req));
  }

  @Put('profile')
  @UseGuards(AuthenticationGuard)
  @Audit(Resource.users, Action.update)
  updateProfile(
    @Req() req: AuthenticatedRequest,
    @Body() updateProfileDto: UpdateProfileDto,
  ) {
    return this.usersService.update(
      getRequestUserId(req),
      { ...updateProfileDto },
      getRequestActor(req),
    );
  }

  @Get('profile')
  @UseGuards(AuthenticationGuard)
  getProfile(@Req() req: AuthenticatedRequest) {
    return this.usersService.findById(getRequestUserId(req));
  }

  @Put(':id/role')
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.users, actions: [Action.update] }])
  @Audit(Resource.users, Action.update)
  updateRole(
    @Param('id') id: string,
    @Body('role') roleId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.usersService.updateRole(id, roleId, getRequestActor(req));
  }

  @Get('customers')
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.users, actions: [Action.read] }])
  getCustomers(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
    @Query('keyword') keyword: string = '',
  ) {
    return this.usersService.findAllCustomers(page, limit, keyword);
  }

  @Get('staffs')
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.users, actions: [Action.read] }])
  getStaffs(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
    @Query('keyword') keyword: string = '',
  ) {
    return this.usersService.findAllStaff(page, limit, keyword);
  }

  @UseGuards(AuthenticationGuard)
  @Post('wishlist/:productId')
  toggleWishlist(
    @Param('productId') productId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.usersService.toggleWishlist(getRequestUserId(req), productId);
  }

  @UseGuards(AuthenticationGuard)
  @Get('wishlist')
  getWishlist(
    @Req() req: AuthenticatedRequest,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ) {
    return this.usersService.getWishlist(getRequestUserId(req), page, limit);
  }

  @Patch(':id/status')
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.users, actions: [Action.update] }])
  @Audit(Resource.users, Action.update)
  updateStatus(
    @Param('id') id: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.usersService.updateStatus(id, isActive, getRequestActor(req));
  }

  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.users, actions: [Action.read] }])
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.usersService.findById(id);
  }

  @Put(':id')
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.users, actions: [Action.update] }])
  @Audit(Resource.users, Action.update)
  async updateUser(
    @Param('id') id: string,
    @Body() updateData: AdminUpdateUserDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.usersService.update(id, { ...updateData }, getRequestActor(req));
  }

  @Delete(':id')
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.users, actions: [Action.delete] }])
  @Audit(Resource.users, Action.delete)
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.usersService.remove(id, getRequestActor(req));
  }
}
