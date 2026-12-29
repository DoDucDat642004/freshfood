import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { UsersService } from './users.service';
import { User } from './entities/user.entity';
import { RolesService } from '../roles/roles.service';

describe('UsersService', () => {
  let service: UsersService;
  const exec = jest.fn();
  const populate = jest.fn(() => ({ exec }));
  const select = jest.fn(() => ({ populate }));
  const findOne = jest.fn(() => ({ select }));
  const userModel = { find: jest.fn(() => ({ findOne })) };

  beforeEach(async () => {
    exec.mockReset();
    populate.mockClear();
    select.mockClear();
    findOne.mockClear();
    userModel.find.mockClear();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getModelToken(User.name), useValue: userModel },
        { provide: RolesService, useValue: {} },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('finds active user by email with password projection and role population', async () => {
    exec.mockResolvedValue({ email: 'user@example.com' });
    const result = await service.findByEmail('user@example.com');
    expect(userModel.find).toHaveBeenCalledWith({ isDeleted: false });
    expect(findOne).toHaveBeenCalledWith({ email: 'user@example.com' });
    expect(select).toHaveBeenCalledWith('+password');
    expect(populate).toHaveBeenCalledWith('roleId');
    expect(result).toEqual({ email: 'user@example.com' });
  });
});
