import { Test, TestingModule } from '@nestjs/testing';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { AuthenticationGuard } from 'src/guards/authentication.guard';
import { AuthorizationGuard } from 'src/guards/authorization.guard';
import { AuditInterceptor } from 'src/common/interceptors/audit.interceptor';

describe('OrdersController', () => {
  let controller: OrdersController;
  const ordersService = {
    create: jest.fn(),
    findByUser: jest.fn(),
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    Object.values(ordersService).forEach((fn) => fn.mockReset());
    const module: TestingModule = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [{ provide: OrdersService, useValue: ordersService }],
    })
      .overrideGuard(AuthenticationGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(AuthorizationGuard)
      .useValue({ canActivate: () => true })
      .overrideInterceptor(AuditInterceptor)
      .useValue({ intercept: (_ctx: any, next: any) => next.handle() })
      .compile();

    controller = module.get<OrdersController>(OrdersController);
  });

  it('delegates create to OrdersService with dto and req.user', async () => {
    const dto = { items: [] } as any;
    const req = { user: { userId: 'u1' } };
    ordersService.create.mockResolvedValue({ _id: 'o1' });
    const res = await controller.create(dto, req);
    expect(ordersService.create).toHaveBeenCalledWith(dto, req.user);
    expect(res).toEqual({ _id: 'o1' });
  });

  it('delegates findByUser using req.userId', async () => {
    ordersService.findByUser.mockResolvedValue([]);
    await controller.findByUser({ userId: 'u1' });
    expect(ordersService.findByUser).toHaveBeenCalledWith('u1');
  });
});
