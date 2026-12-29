import {
  BadRequestException,
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Types } from 'mongoose';
import { of, lastValueFrom } from 'rxjs';
import { AuthorizationGuard } from './guards/authorization.guard';
import { CouponsService } from './coupons/coupons.service';
import { InventoryService } from './inventory/inventory.service';
import { InventoryType } from './inventory/enums/inventory_type.enum';
import { OrdersService } from './orders/orders.service';
import { OrdersController } from './orders/orders.controller';
import { WebhookController } from './webhook/webhook.controller';
import { AuditInterceptor } from './common/interceptors/audit.interceptor';
import { AuthService } from './auth/auth.service';
import { UploadController } from './upload/upload.controller';

function buildHttpContext(
  req: Record<string, any>,
  handler = () => {},
  cls = class {},
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({}),
      getNext: () => ({}),
    }),
    getHandler: () => handler,
    getClass: () => cls,
  } as unknown as ExecutionContext;
}

describe('FreshFood Security and Domain Invariants', () => {
  describe('AuthorizationGuard Customer RBAC enforcement', () => {
    it('blocks Customer from accessing @Permissions-protected admin routes when not @OptionalAuth', async () => {
      const reflector = {
        getAllAndOverride: jest
          .fn()
          .mockReturnValueOnce([{ resource: 'products', actions: ['create'] }])
          .mockReturnValueOnce(false),
      } as unknown as Reflector;
      const usersService = {
        getUserPermissions: jest.fn().mockResolvedValue([]),
      } as any;
      const guard = new AuthorizationGuard(reflector, usersService);

      const ctx = buildHttpContext({
        userId: 'cust-1',
        user: { userId: 'cust-1', role: 'Customer' },
      });

      await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
    });

    it('allows authenticated Customer on @OptionalAuth public routes', async () => {
      const reflector = {
        getAllAndOverride: jest
          .fn()
          .mockReturnValueOnce([{ resource: 'products', actions: ['read'] }])
          .mockReturnValueOnce(true),
      } as unknown as Reflector;
      const usersService = {
        getUserPermissions: jest.fn(),
      } as any;
      const guard = new AuthorizationGuard(reflector, usersService);

      const ctx = buildHttpContext({
        userId: 'cust-1',
        user: { userId: 'cust-1', role: 'Customer' },
      });

      await expect(guard.canActivate(ctx)).resolves.toBe(true);
      expect(usersService.getUserPermissions).not.toHaveBeenCalled();
    });
  });

  describe('InventoryService atomic stock adjustment', () => {
    it('uses atomic conditional findOneAndUpdate instead of non-atomic read-modify-save', async () => {
      const prodId = new Types.ObjectId().toString();
      const productModel = {
        findOneAndUpdate: jest.fn().mockResolvedValue({
          _id: prodId,
          stock: 3,
          sold: 2,
        }),
        findById: jest.fn(),
      } as any;
      const logModel = { create: jest.fn().mockResolvedValue({}) } as any;
      const service = new InventoryService(logModel, productModel);

      const res = await service.adjustStock(
        prodId,
        -2,
        InventoryType.SALE,
        'Order checkout',
        { userId: 'u1', email: 'u1@test.com', role: 'Customer' },
        'ord-1',
      );

      expect(productModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: prodId,
          stock: { $gte: 2 },
        }),
        expect.objectContaining({
          $inc: expect.objectContaining({ stock: -2, sold: 2 }),
        }),
        expect.objectContaining({ returnDocument: 'after' }),
      );
      expect(res.stock).toBe(3);
    });
  });

  describe('OrdersService transactional rollback, idempotency, and cancel safety', () => {
    it('aborts cancellation on inventory failure and never refunds a coupon early', async () => {
      const session = {};
      const transaction = jest.fn(async (work) => work(session));
      const order = {
        items: [{ productId: 'p', quantity: 1 }],
        coupons: [{ code: 'SALE' }],
      };
      const findOneAndUpdate = jest.fn(() => ({ lean: async () => order }));
      const adjustStock = jest
        .fn()
        .mockRejectedValue(new Error('inventory write failed'));
      const decrementUsage = jest.fn();
      const service = new OrdersService(
        { db: { transaction }, findOneAndUpdate } as any,
        {} as any,
        { adjustStock } as any,
        { decrementUsage } as any,
      );
      await expect(service.cancelOrder('ord', { userId: 'u' })).rejects.toThrow(
        'inventory write failed',
      );
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'u' }),
        expect.anything(),
        { session, returnDocument: 'before' },
      );
      expect(adjustStock.mock.calls[0][8]).toBe(session);
      expect(decrementUsage).not.toHaveBeenCalled();
    });

    it('rejects repeated admin cancellation without touching stock', async () => {
      const adjustStock = jest.fn();
      const service = new OrdersService(
        {
          db: { transaction: (work: any) => work({}) },
          findOneAndUpdate: () => ({ lean: async () => null }),
        } as any,
        {} as any,
        { adjustStock } as any,
        {} as any,
      );
      await expect(service.adminCancelOrder('ord', {})).rejects.toThrow(
        BadRequestException,
      );
      expect(adjustStock).not.toHaveBeenCalled();
    });

    it('does not retry writes outside a transaction on standalone MongoDB', async () => {
      const transaction = jest.fn().mockRejectedValue({ code: 20 });
      const create = jest.fn();
      const service = new OrdersService(
        { db: { transaction }, create } as any,
        {} as any,
        {} as any,
        {} as any,
      );
      await expect(service.create({ items: [{}] } as any, {})).rejects.toThrow(
        'replica set',
      );
      expect(create).not.toHaveBeenCalled();
    });
  });

  describe('CouponsService usedCount and minOrderValue enforcement', () => {
    it('queries $usedCount (not $usageCount) in findActiveCoupons and enforces minOrderValue in validateCoupon', async () => {
      const queryChain = {
        sort: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([]),
      };
      const couponModel = {
        find: jest.fn().mockReturnValue(queryChain),
        findOne: jest.fn().mockResolvedValue({
          code: 'VIP100',
          isActive: true,
          isDeleted: false,
          expiryDate: new Date(Date.now() + 86400_000),
          usageLimit: 10,
          usedCount: 2,
          minOrderValue: 300000,
        }),
      } as any;
      const service = new CouponsService(couponModel);

      await service.findActiveCoupons();
      const filterArg = JSON.stringify(couponModel.find.mock.calls[0][0]);
      expect(filterArg).toContain('$usedCount');
      expect(filterArg).not.toContain('$usageCount');

      await expect(service.validateCoupon('VIP100', 150000)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('WebhookController fail-closed API key validation', () => {
    const prev = process.env.SEPAY_API_KEY;
    afterEach(() => {
      if (prev === undefined) delete process.env.SEPAY_API_KEY;
      else process.env.SEPAY_API_KEY = prev;
    });

    it('rejects missing header even when SEPAY_API_KEY is unset', async () => {
      delete process.env.SEPAY_API_KEY;
      const controller = new WebhookController({
        handleSepayWebhook: jest.fn(),
      } as any);

      await expect(
        controller.handleSepay({ id: 1 } as any, undefined as any),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('AuditInterceptor and AuthService credential redaction & Google email verification', () => {
    it('redacts plaintext and hashed passwords before writing audit logs', async () => {
      const reflector = {
        get: jest.fn().mockReturnValue({ resource: 'users', action: 'UPDATE' }),
      } as unknown as Reflector;
      const auditLogsService = { log: jest.fn().mockResolvedValue({}) } as any;
      const interceptor = new AuditInterceptor(reflector, auditLogsService);

      const ctx = buildHttpContext({
        ip: '127.0.0.1',
        headers: { 'user-agent': 'jest' },
        params: { id: 'u1' },
        user: { userId: 'u1' },
        body: {
          oldPassword: 'secret-old-password',
          newPassword: 'secret-new-password',
        },
      });

      await lastValueFrom(
        interceptor.intercept(ctx, {
          handle: () =>
            of({
              message: 'ok',
              oldData: { _id: 'u1', oldPassword: 'secret-old-password' },
              newData: { _id: 'u1', newPassword: '$2b$10$hashedvalue' },
            }),
        }),
      );

      expect(auditLogsService.log).toHaveBeenCalledTimes(1);
      const logged = JSON.stringify(auditLogsService.log.mock.calls[0][0]);
      expect(logged).not.toContain('secret-old-password');
      expect(logged).not.toContain('$2b$10$hashedvalue');
    });

    it('rejects Google OAuth tokens without a verified email address instead of fabricating name@gmail.com', async () => {
      const service = new AuthService(
        {} as any,
        {} as any,
        {} as any,
        { sign: jest.fn() } as any,
        {} as any,
        {} as any,
        { findByEmail: jest.fn() } as any,
      );
      (service as any).googleClient = {
        verifyIdToken: jest.fn().mockResolvedValue({
          getPayload: () => ({
            name: 'Attacker',
            email: undefined,
            email_verified: false,
            sub: 'g-123',
          }),
        }),
      };

      await expect(service.loginWithGoogle('fake-id-token')).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('OrdersController IDOR protection and UploadController file validation', () => {
    it('blocks Customer from reading another user order via GET /orders/:id', async () => {
      const ordersService = {
        findOne: jest.fn().mockResolvedValue({
          _id: 'ord-other',
          userId: new Types.ObjectId('507f1f77bcf86cd799439011'),
        }),
      } as any;
      const controller = new OrdersController(ordersService);

      await expect(
        (controller as any).findOne('ord-other', {
          userId: '507f1f77bcf86cd799439099',
          user: { userId: '507f1f77bcf86cd799439099', role: 'Customer' },
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects SVG/HTML uploads in UploadController', () => {
      const controller = new UploadController({
        get: () => 'http://localhost:4000',
      } as unknown as import('@nestjs/config').ConfigService);
      expect(() =>
        controller.uploadFile({
          originalname: 'xss.svg',
          mimetype: 'image/svg+xml',
          filename: '123.svg',
          path: '/tmp/nonexistent.svg',
        } as any),
      ).toThrow(BadRequestException);
    });
  });
});
