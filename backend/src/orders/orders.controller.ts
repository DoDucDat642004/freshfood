import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Put,
  Req,
  Headers,
  UseGuards,
  Query,
  UseInterceptors,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dtos/create-order.dto';
import { AuthenticationGuard } from 'src/guards/authentication.guard';
import { AuthorizationGuard } from 'src/guards/authorization.guard';
import { AuditInterceptor } from 'src/common/interceptors/audit.interceptor';
import { Audit } from 'src/common/decorators/audit.decorator';
import { Resource } from 'src/roles/enums/resource.enum';
import { Permissions } from '../common/decorators/permissions.decorator';
import { Action } from 'src/roles/enums/action.enum';
import { getRequestActor, type AuthenticatedRequest } from 'src/common/interfaces/request-actor.interface';

@Controller('orders')
@UseInterceptors(AuditInterceptor)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @UseGuards(AuthenticationGuard)
  @Audit(Resource.orders, Action.create)
  create(
    @Body() createOrderDto: CreateOrderDto,
    @Req() req: AuthenticatedRequest,
    @Headers('x-idempotency-key') idempotencyKey?: string,
  ) {
    return idempotencyKey
      ? this.ordersService.create(createOrderDto, getRequestActor(req), idempotencyKey)
      : this.ordersService.create(createOrderDto, getRequestActor(req));
  }

  @Get('my-orders')
  @UseGuards(AuthenticationGuard)
  findByUser(@Req() req: AuthenticatedRequest) {
    return this.ordersService.findByUser(req.userId || req.user?.userId || '');
  }

  @Put(':id/cancel')
  @UseGuards(AuthenticationGuard)
  @Audit(Resource.orders, Action.update)
  cancelOrder(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.ordersService.cancelOrder(id, getRequestActor(req));
  }

  @Get()
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.orders, actions: [Action.read] }])
  findAll(
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 10,
    @Query('keyword') keyword: string = '',
  ) {
    return this.ordersService.findAll(Number(page), Number(limit), keyword);
  }

  @Get('/user/:userId')
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.orders, actions: [Action.read] }])
  getAllOrdersByUserId(@Param('userId') userId: string) {
    return this.ordersService.getAllOrdersByUserId(userId);
  }

  @Put(':id/status')
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.orders, actions: [Action.update] }])
  @Audit(Resource.orders, Action.update)
  updateStatus(
    @Param('id') id: string,
    @Body('status') status: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.ordersService.updateStatus(id, status, getRequestActor(req));
  }

  @Put(':id/admin-cancel')
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.orders, actions: [Action.update] }])
  @Audit(Resource.orders, Action.update)
  adminCancel(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.ordersService.adminCancelOrder(id, getRequestActor(req));
  }

  @Put(':id/payment-status')
  @UseGuards(AuthenticationGuard, AuthorizationGuard)
  @Permissions([{ resource: Resource.orders, actions: [Action.update] }])
  @Audit(Resource.orders, Action.update)
  updatePaymentStatus(
    @Param('id') id: string,
    @Body('paymentStatus') paymentStatus: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.ordersService.updatePaymentStatus(id, paymentStatus, getRequestActor(req));
  }

  @Get(':id')
  @UseGuards(AuthenticationGuard)
  async findOne(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const order = await this.ordersService.findOne(id);
    if (!order) {
      throw new NotFoundException('Đơn hàng không tồn tại');
    }

    const rawRole = req?.user?.role;
    const roleName =
      typeof rawRole === 'object' && rawRole !== null ? rawRole.name : rawRole;
    const callerId = String(req?.user?.userId || req?.userId || '');
    const ownerId = order.userId ? String(order.userId) : '';

    if (roleName === 'Customer' || !roleName) {
      if (!callerId || ownerId !== callerId) {
        throw new ForbiddenException('Bạn không có quyền xem đơn hàng này');
      }
    }

    return order;
  }
}
