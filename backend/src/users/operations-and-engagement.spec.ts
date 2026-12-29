import {
  BadRequestException,
  ExecutionContext,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { lastValueFrom, of } from 'rxjs';
import { Types } from 'mongoose';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { ReviewsService } from 'src/reviews/reviews.service';
import { ReviewsController } from 'src/reviews/reviews.controller';
import { BlogsService } from 'src/blogs/blogs.service';
import { BlogsController } from 'src/blogs/blogs.controller';
import { CategoriesService } from 'src/categories/categories.service';
import { CategoriesController } from 'src/categories/categories.controller';
import { SuppliersService } from 'src/suppliers/suppliers.service';
import { SuppliersController } from 'src/suppliers/suppliers.controller';
import { DepartmentsService } from 'src/departments/departments.service';
import { DepartmentsController } from 'src/departments/departments.controller';
import { ContactService } from 'src/contacts/contacts.service';
import { ContactController } from 'src/contacts/contacts.controller';
import { RolesService } from 'src/roles/roles.service';
import { RolesController } from 'src/roles/roles.controller';
import { StatisticsService } from 'src/statistics/statistics.service';
import { StatisticsController } from 'src/statistics/statistics.controller';
import { AuditLogsService } from 'src/audit-logs/audit-logs.service';
import { AuditLogsController } from 'src/audit-logs/audit-logs.controller';
import { AuditInterceptor } from 'src/common/interceptors/audit.interceptor';
import { UploadController } from 'src/upload/upload.controller';

function makeChain<T>(result: T) {
  const chain: any = {
    findOne: jest.fn(() => chain),
    skip: jest.fn(() => chain),
    limit: jest.fn(() => chain),
    sort: jest.fn(() => chain),
    populate: jest.fn(() => chain),
    select: jest.fn(() => chain),
    lean: jest.fn(() => chain),
    exec: jest.fn(() => Promise.resolve(result)),
    then: (resolve: (val: T) => unknown, reject?: (err: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

describe('Users, Reviews, Content, Operations, Audit & Upload Flows', () => {
  it('manages UsersService & UsersController customer/staff lifecycle, profile sanitization, and wishlist', async () => {
    const savedDocs: any[] = [];
    const userModel: any = jest.fn().mockImplementation((doc) => ({
      ...doc,
      save: jest.fn().mockImplementation(async () => {
        savedDocs.push(doc);
        return { _id: new Types.ObjectId(), ...doc };
      }),
    }));
    userModel.find = jest.fn();
    userModel.findById = jest.fn();
    userModel.findByIdAndUpdate = jest.fn();
    userModel.countDocuments = jest.fn();
    userModel.create = jest.fn((d) => Promise.resolve(d));

    const custRoleId = new Types.ObjectId();
    const rolesService = {
      getRoleByName: jest.fn(),
      createRole: jest.fn().mockResolvedValue({ _id: custRoleId }),
    };

    const service = new UsersService(userModel, rolesService as any);
    const controller = new UsersController(service);

    rolesService.getRoleByName.mockResolvedValueOnce(null);
    const newCust = await service.createCustomer({
      name: 'Cust',
      email: 'c@ff.vn',
    });
    expect(rolesService.createRole).toHaveBeenCalledWith({
      name: 'Customer',
      permissions: [],
    });
    expect(newCust.roleId).toEqual(custRoleId);

    userModel.find.mockReturnValue(makeChain([{ email: 'c@ff.vn' }]));
    await expect(service.findByEmail('c@ff.vn')).resolves.toHaveLength(1);
    await expect(controller.getProfile({ userId: 'u1' })).resolves.toHaveLength(1);
    await expect(controller.findAll()).resolves.toHaveLength(1);
    await expect(controller.findOne('u1')).resolves.toHaveLength(1);

    const roleHex = new Types.ObjectId().toHexString();
    const deptHex = new Types.ObjectId().toHexString();
    const createdStaff = await controller.createStaff(
      {
        name: 'Staff',
        email: 's@ff.vn',
        password: 'Password@123',
        roleId: roleHex,
        department: deptHex,
      } as any,
      { user: { userId: 'admin-1' } },
    );
    expect(createdStaff.password).not.toBe('Password@123');
    expect(createdStaff.department).toBeInstanceOf(Types.ObjectId);

    rolesService.getRoleByName.mockResolvedValueOnce(null);
    await expect(controller.getCustomers(1, 10, '')).resolves.toEqual({
      data: [],
      total: 0,
      page: 1,
      lastPage: 0,
    });

    const searchId = new Types.ObjectId().toHexString();
    rolesService.getRoleByName.mockResolvedValue({ _id: custRoleId });
    userModel.countDocuments.mockResolvedValue(1);
    await expect(controller.getCustomers(1, 10, searchId)).resolves.toMatchObject({
      total: 1,
    });
    await expect(controller.getStaffs(1, 10, searchId)).resolves.toMatchObject({
      total: 1,
    });

    userModel.findById.mockReturnValueOnce(makeChain(null));
    await expect(service.getUserPermissions('u-missing')).rejects.toThrow(
      'User not found',
    );
    userModel.findById.mockReturnValueOnce(makeChain({ _id: 'u1', roleId: null }));
    await expect(service.getUserPermissions('u1')).rejects.toThrow(
      'Role not found',
    );
    userModel.findById.mockReturnValueOnce(
      makeChain({ _id: 'u1', roleId: { permissions: [{ resource: 'orders' }] } }),
    );
    await expect(service.getUserPermissions('u1')).resolves.toEqual([
      { resource: 'orders' },
    ]);

    userModel.findById.mockReturnValue(makeChain({ _id: 'u1', name: 'Old' }));
    userModel.findByIdAndUpdate.mockReturnValue(
      makeChain({ _id: 'u1', name: 'Safe' }),
    );
    await controller.updateProfile(
      { userId: 'u1', user: { userId: 'u1' } },
      {
        name: 'Safe',
        password: 'hacked',
        roleId: 'escalated',
        refreshToken: 'stolen',
        department: deptHex,
      } as any,
    );
    const updatePayload = userModel.findByIdAndUpdate.mock.calls[0][1];
    expect(updatePayload.password).toBeUndefined();
    expect(updatePayload.roleId).toBeUndefined();
    expect(updatePayload.refreshToken).toBeUndefined();
    expect(updatePayload.department).toBeInstanceOf(Types.ObjectId);

    await controller.updateRole('u1', roleHex, { user: { userId: 'a1' } });
    await controller.updateStatus('u1', false, { user: { userId: 'a1' } });
    await controller.updateUser('u1', { name: 'Edited' } as any, {
      user: { userId: 'a1' },
    });
    await controller.remove('u1', { user: { userId: 'a1' } });

    const prodHex = new Types.ObjectId().toHexString();
    userModel.findById.mockResolvedValueOnce(null);
    await expect(
      controller.toggleWishlist(prodHex, { user: { userId: 'u1' } }),
    ).rejects.toThrow(NotFoundException);

    userModel.findById.mockResolvedValueOnce({ wishlist: [] });
    await expect(
      controller.toggleWishlist(prodHex, { user: { userId: 'u1' } }),
    ).resolves.toMatchObject({ status: 'added' });

    userModel.findById.mockResolvedValueOnce({
      wishlist: [new Types.ObjectId(prodHex)],
    });
    await expect(
      controller.toggleWishlist(prodHex, { user: { userId: 'u1' } }),
    ).resolves.toMatchObject({ status: 'removed' });

    userModel.findById.mockReturnValueOnce(
      makeChain({ wishlist: ['p1', 'p2', 'p3'] }),
    );
    const wl = await controller.getWishlist({ user: { userId: 'u1' } }, 1, 2);
    expect(wl).toEqual({ data: ['p1', 'p2'], total: 3, page: 1, lastPage: 2 });
  });

  it('exercises Reviews, Blogs, Categories, Suppliers, Departments, Contacts, Roles & Statistics', async () => {
    const uid = new Types.ObjectId().toHexString();
    const pid = new Types.ObjectId().toHexString();
    const rid = new Types.ObjectId().toHexString();

    const reviewDoc = {
      _id: rid,
      productId: new Types.ObjectId(pid),
      rating: 4,
      comment: 'Tươi',
      isHidden: false,
      save: jest.fn().mockImplementation(async function (this: any) {
        return this;
      }),
    };
    const reviewModel = {
      create: jest.fn().mockResolvedValue(reviewDoc),
      aggregate: jest
        .fn()
        .mockResolvedValueOnce([{ avgRating: 4.66, nRating: 3 }])
        .mockResolvedValue([]),
      find: jest.fn(() => makeChain([reviewDoc])),
      findOne: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(reviewDoc),
      findById: jest.fn().mockResolvedValueOnce(null).mockResolvedValue(reviewDoc),
    };
    const productModel = {
      findByIdAndUpdate: jest.fn(),
      countDocuments: jest.fn().mockResolvedValue(2),
      find: jest.fn(() => makeChain([{ name: 'Top 1', sold: 99 }])),
    };
    const reviewsCtrl = new ReviewsController(
      new ReviewsService(reviewModel as any, productModel as any),
    );
    await reviewsCtrl.create(
      { productId: pid, rating: 5, comment: 'Ngon' } as any,
      { user: { userId: uid } },
    );
    expect(productModel.findByIdAndUpdate).toHaveBeenCalledWith(pid, {
      rating: 4.7,
      reviewsCount: 3,
    });
    await expect(reviewsCtrl.findByProduct(pid)).resolves.toHaveLength(1);
    await expect(
      reviewsCtrl.update(rid, { rating: 5 }, { user: { userId: uid } }),
    ).rejects.toThrow(NotFoundException);
    await reviewsCtrl.update(
      rid,
      { rating: 5, comment: 'Rất ngon', images: ['a.jpg'] },
      { user: { userId: uid } },
    );
    await expect(
      reviewsCtrl.reply(rid, { replyComment: 'Cảm ơn' }, { user: { userId: 'a1' } }),
    ).rejects.toThrow(NotFoundException);
    const replied = await reviewsCtrl.reply(
      rid,
      { replyComment: 'Cảm ơn bạn' },
      { user: { userId: 'a1' } },
    );
    expect(replied.replyComment).toBe('Cảm ơn bạn');
    const hidden = await reviewsCtrl.toggleHidden(rid);
    expect(hidden.isHidden).toBe(true);

    const bid = new Types.ObjectId().toHexString();
    const blogModel = {
      create: jest.fn((d) => Promise.resolve(d)),
      find: jest.fn(() => makeChain([{ title: 'B1' }])),
      countDocuments: jest.fn().mockResolvedValue(1),
      findById: jest
        .fn()
        .mockReturnValueOnce(makeChain({ isDeleted: true }))
        .mockReturnValue(makeChain({ _id: bid, isDeleted: false })),
      findOne: jest.fn(() => makeChain({ slug: 'meo-chon-rau' })),
      findByIdAndUpdate: jest.fn().mockResolvedValue({ _id: bid }),
    };
    const blogsCtrl = new BlogsController(new BlogsService(blogModel as any));
    await blogsCtrl.create({ title: 'B1' } as any, { user: { userId: uid } });
    await blogsCtrl.findPublished(1, 10);
    await blogsCtrl.findAll(1, 10, 'rau');
    await expect(blogsCtrl.findOne(bid)).rejects.toThrow(NotFoundException);
    await expect(blogsCtrl.findOne(bid)).resolves.toMatchObject({ _id: bid });
    await expect(blogsCtrl.findOne('meo-chon-rau')).resolves.toMatchObject({
      slug: 'meo-chon-rau',
    });
    await expect(blogsCtrl.update('bad', {} as any)).rejects.toThrow(
      NotFoundException,
    );
    await blogsCtrl.update(bid, { title: 'B2' } as any);
    await blogsCtrl.remove(bid);

    const crudModel = {
      create: jest.fn((d) => Promise.resolve(d)),
      findOne: jest.fn().mockResolvedValueOnce({ name: 'Dup' }).mockResolvedValue(null),
      find: jest.fn(() => makeChain([{ _id: bid }])),
      countDocuments: jest.fn().mockResolvedValue(1),
      findById: jest.fn(() => makeChain({ _id: bid })),
      findByIdAndUpdate: jest.fn().mockResolvedValue({ _id: bid }),
    };

    const catCtrl = new CategoriesController(
      new CategoriesService(crudModel as any),
    );
    await catCtrl.create({ name: 'Rau' } as any);
    await catCtrl.findAll();
    await catCtrl.findAllAdmin(1, 10, 'rau');
    await catCtrl.updateActive(bid, false);
    await catCtrl.update(bid, { name: 'Củ' } as any);
    await catCtrl.remove(bid);

    const supCtrl = new SuppliersController(
      new SuppliersService(crudModel as any),
    );
    await supCtrl.create({ name: 'Farm' } as any);
    await supCtrl.findAll(1, 10, bid);
    await supCtrl.findOne(bid);
    await supCtrl.update(bid, { name: 'Farm 2' } as any);
    await supCtrl.remove(bid);

    const deptService = new DepartmentsService(crudModel as any);
    const deptCtrl = new DepartmentsController(deptService);
    await expect(deptCtrl.create({ name: 'Dup' } as any)).rejects.toThrow(
      BadRequestException,
    );
    await deptCtrl.create({ name: 'Kho vận' } as any);
    await deptCtrl.findAll(1, 10, bid);
    await deptService.findOne(bid);
    await deptCtrl.updateActive(bid, true);
    await deptCtrl.update(bid, { description: 'Logistics' } as any);
    await deptCtrl.remove(bid);

    const contactDoc = {
      email: 'khach@ff.vn',
      name: 'Khách',
      message: 'Hỏi giá',
      status: 'PENDING',
      save: jest.fn(),
    };
    const contactModel = {
      create: jest.fn((d) => Promise.resolve(d)),
      find: jest.fn(() => makeChain([contactDoc])),
      countDocuments: jest.fn().mockResolvedValue(1),
      findById: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(contactDoc),
    };
    const mailSvc = {
      sendContactReply: jest
        .fn()
        .mockResolvedValue(undefined),
    };
    const contactCtrl = new ContactController(
      new ContactService(contactModel as any, mailSvc as any),
    );
    await contactCtrl.create({ name: 'K' } as any, {});
    await contactCtrl.findAll(1, 10, bid);
    await expect(
      contactCtrl.reply('missing', 'Trả lời', { user: { userId: uid } }),
    ).rejects.toThrow(NotFoundException);
    const rep = await contactCtrl.reply(bid, 'Đã phản hồi', {
      user: { userId: uid },
    });
    expect(rep.newData.status).toBe('REPLIED');

    const roleModel = {
      findOne: jest.fn().mockResolvedValueOnce({ name: 'Admin' }).mockResolvedValue(null),
      create: jest.fn((d) => Promise.resolve(d)),
      find: jest.fn(() => makeChain([{ name: 'Staff' }])),
      findById: jest.fn(() => makeChain({ name: 'Staff' })),
      findByIdAndUpdate: jest.fn().mockResolvedValue({ name: 'Staff2' }),
    };
    const rolesCtrl = new RolesController(new RolesService(roleModel as any));
    await expect(rolesCtrl.createRole({ name: 'Admin' } as any)).rejects.toThrow(
      BadRequestException,
    );
    await rolesCtrl.createRole({ name: 'Cashier', permissions: [] } as any);
    await rolesCtrl.getAllRoles();
    await rolesCtrl.getResource();
    await rolesCtrl.getAction();
    await rolesCtrl.getRoleById(bid);
    await rolesCtrl.updateRole(bid, { name: 'Lead' } as any);
    await rolesCtrl.deleteRole(bid);

    const orderAggModel = {
      aggregate: jest
        .fn()
        .mockResolvedValueOnce([{ total: 1500000 }])
        .mockResolvedValueOnce([{ _id: '2026-12-29', total: 1500000, count: 3 }]),
      countDocuments: jest.fn().mockResolvedValue(12),
      find: jest.fn(() => makeChain([{ totalAmount: 500000 }])),
    };
    const statsCtrl = new StatisticsController(
      new StatisticsService(
        orderAggModel as any,
        productModel as any,
        { countDocuments: jest.fn().mockResolvedValue(40) } as any,
      ),
    );
    const dashboard = await statsCtrl.getDashboard();
    expect(dashboard.summary).toEqual({
      revenue: 1500000,
      orders: 12,
      users: 40,
      lowStock: 2,
    });
  });

  it('filters AuditLogs, redacts sensitive keys in AuditInterceptor, and verifies UploadController magic bytes', async () => {
    const aid = new Types.ObjectId().toHexString();
    const auditModel = {
      create: jest.fn((d) => Promise.resolve(d)),
      find: jest.fn(() => makeChain([{ _id: aid }])),
      countDocuments: jest.fn().mockResolvedValue(1),
      findById: jest.fn().mockReturnValueOnce(makeChain(null)).mockReturnValueOnce(makeChain({ _id: aid })),
    };
    const auditService = new AuditLogsService(auditModel as any);
    const auditCtrl = new AuditLogsController(auditService);

    const logs = await auditCtrl.findAll(
      1,
      10,
      aid,
      '2026-12-01',
      '2026-12-31',
    );
    expect(logs.total).toBe(1);
    await expect(auditCtrl.findOne('bad')).rejects.toThrow(NotFoundException);
    await expect(auditCtrl.findOne(aid)).rejects.toThrow(NotFoundException);
    await expect(auditCtrl.findOne(aid)).resolves.toMatchObject({ _id: aid });

    const reflector = { get: jest.fn() } as unknown as Reflector;
    const interceptor = new AuditInterceptor(reflector, auditService);
    const circular: Record<string, any> = { password: 'secret', ok: 'yes' };
    circular.self = circular;

    (reflector.get as jest.Mock).mockReturnValueOnce({
      resource: 'users',
      action: 'UPDATE',
    });
    const ctx = {
      getHandler: () => () => undefined,
      switchToHttp: () => ({
        getRequest: () => ({
          user: { userId: 'admin-1' },
          ip: '127.0.0.1',
          headers: { 'user-agent': ['JestAgent'] },
          params: { id: aid },
          body: {},
        }),
      }),
    } as unknown as ExecutionContext;

    const unwrapped = await lastValueFrom(
      interceptor.intercept(ctx, {
        handle: () =>
          of({
            oldData: circular,
            newData: { _id: aid, name: 'Updated', refreshToken: 'tok' },
          }),
      }),
    );
    expect(unwrapped).toEqual({
      _id: aid,
      name: 'Updated',
      refreshToken: 'tok',
    });
    const loggedArg = auditModel.create.mock.calls[0][0];
    expect(loggedArg.oldValue.password).toBe('[REDACTED]');
    expect(loggedArg.oldValue.self).toBe('[Circular]');
    expect(loggedArg.newValue.refreshToken).toBe('[REDACTED]');

    const uploadCtrl = new UploadController({
      get: jest.fn().mockReturnValue('https://api.freshfood.vn/'),
    } as unknown as ConfigService);

    expect(() => uploadCtrl.uploadFile(undefined as any)).toThrow(
      BadRequestException,
    );

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-upload-'));
    try {
      const svgPath = path.join(tmpDir, 'payload.svg');
      fs.writeFileSync(svgPath, '<svg onload="alert(1)"/>');
      expect(() =>
        uploadCtrl.uploadFile({
          originalname: 'payload.svg',
          mimetype: 'image/png',
          filename: 'payload.svg',
          path: svgPath,
        } as any),
      ).toThrow(BadRequestException);
      expect(fs.existsSync(svgPath)).toBe(false);

      const spoofPath = path.join(tmpDir, 'spoof.jpg');
      fs.writeFileSync(spoofPath, '<html>not a real jpeg header</html>');
      expect(() =>
        uploadCtrl.uploadFile({
          originalname: 'spoof.jpg',
          mimetype: 'image/jpeg',
          filename: 'spoof.jpg',
          path: spoofPath,
        } as any),
      ).toThrow('Nội dung file không khớp');
      expect(fs.existsSync(spoofPath)).toBe(false);

      const pngPath = path.join(tmpDir, 'valid.png');
      fs.writeFileSync(
        pngPath,
        Buffer.from([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
        ]),
      );
      const uploaded = uploadCtrl.uploadFile({
        originalname: 'valid.png',
        mimetype: 'image/png',
        filename: '170000-uuid.png',
        path: pngPath,
      } as any);
      expect(uploaded).toEqual({
        url: 'https://api.freshfood.vn/uploads/170000-uuid.png',
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
