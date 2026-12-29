import { Test, TestingModule } from '@nestjs/testing';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AuthenticationGuard } from '../guards/authentication.guard';
import { AuthorizationGuard } from '../guards/authorization.guard';
import { AuditInterceptor } from 'src/common/interceptors/audit.interceptor';

describe('UsersController', () => {
  let controller: UsersController;
  const usersService = {
    findAll: jest.fn(),
    createStaff: jest.fn(),
  };

  beforeEach(async () => {
    usersService.findAll.mockReset();
    usersService.createStaff.mockReset();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [{ provide: UsersService, useValue: usersService }],
    })
      .overrideGuard(AuthenticationGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(AuthorizationGuard)
      .useValue({ canActivate: () => true })
      .overrideInterceptor(AuditInterceptor)
      .useValue({ intercept: (_ctx: any, next: any) => next.handle() })
      .compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('delegates findAll to UsersService', async () => {
    usersService.findAll.mockResolvedValue([{ email: 'a@b.com' }]);
    const res = await controller.findAll();
    expect(usersService.findAll).toHaveBeenCalledTimes(1);
    expect(res).toEqual([{ email: 'a@b.com' }]);
  });
});
