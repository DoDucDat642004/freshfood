import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';
import { OrderStatus } from './enums/order_status.enum';
import { PaymentStatus } from './enums/payment_status.enum';
import { InventoryService } from 'src/inventory/inventory.service';
import { InventoryController } from 'src/inventory/inventory.controller';
import { InventoryType } from 'src/inventory/enums/inventory_type.enum';
import { WebhookService } from 'src/webhook/webhook.service';

function makeChain<T>(result: T) {
  const chain: any = {
    skip: jest.fn(() => chain),
    limit: jest.fn(() => chain),
    sort: jest.fn(() => chain),
    populate: jest.fn(() => chain),
    select: jest.fn(() => chain),
    lean: jest.fn(() => Promise.resolve(result)),
    exec: jest.fn(() => Promise.resolve(result)),
    session: jest.fn(() => Promise.resolve(result)),
    then: (resolve: (val: T) => unknown, reject?: (err: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

describe('Orders, Inventory & SePay Webhook Behavioral Flows', () => {
  describe('OrdersService & OrdersController', () => {
    let orderModel: Record<string, any>;
    let productModel: { findById: jest.Mock };
    let inventoryService: { adjustStock: jest.Mock };
    let couponsService: {
      validateCoupon: jest.Mock;
      incrementUsage: jest.Mock;
      decrementUsage: jest.Mock;
    };
    let service: OrdersService;
    let controller: OrdersController;

    beforeEach(() => {
      orderModel = {
        findOne: jest.fn(),
        create: jest.fn(),
        find: jest.fn(),
        countDocuments: jest.fn(),
        findById: jest.fn(),
        findOneAndUpdate: jest.fn(),
        findByIdAndUpdate: jest.fn(),
        db: {
          transaction: jest.fn((work: (s: any) => unknown) => work({ tx: 1 })),
        },
      };
      productModel = { findById: jest.fn() };
      inventoryService = { adjustStock: jest.fn() };
      couponsService = {
        validateCoupon: jest.fn(),
        incrementUsage: jest.fn(),
        decrementUsage: jest.fn(),
      };
      service = new OrdersService(
        orderModel as any,
        productModel as any,
        inventoryService as any,
        couponsService as any,
      );
      controller = new OrdersController(service);
    });

    it('enforces idempotency keys, replica-set error translation, and full-discount order auto-confirmation', async () => {
      await expect(
        service.create({ items: [] } as any, { userId: 'u1' }),
      ).rejects.toThrow('ít nhất 1 sản phẩm');

      orderModel.findOne.mockResolvedValueOnce({ _id: 'existing-order' });
      const cached = await controller.create(
        {
          items: [{ productId: 'p1', quantity: 1 }],
          customerInfo: {} as any,
          paymentMethod: 'COD',
        },
        { user: { userId: 'u1' } } as any,
        'idem-key-1',
      );
      expect(cached).toEqual({ _id: 'existing-order' });

      orderModel.db.transaction.mockRejectedValueOnce({ code: 20 });
      await expect(
        service.create(
          {
            items: [{ productId: 'p1', quantity: 1 }],
            customerInfo: {} as any,
            paymentMethod: 'COD',
          } as any,
          { userId: 'u1' },
        ),
      ).rejects.toThrow(ServiceUnavailableException);

      orderModel.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ _id: 'won-race-order' });
      orderModel.db.transaction.mockRejectedValueOnce({ code: 11000 });
      await expect(
        service.create(
          {
            items: [{ productId: 'p1', quantity: 1 }],
            customerInfo: {} as any,
            paymentMethod: 'COD',
            idempotencyKey: 'race-key',
          } as any,
          { userId: 'u1' },
        ),
      ).resolves.toEqual({ _id: 'won-race-order' });

      const pid = new Types.ObjectId();
      productModel.findById.mockReturnValueOnce(
        makeChain({
          _id: pid,
          name: 'Bơ Sáp',
          price: 100000,
          stock: 5,
          isAvailable: true,
          isDeleted: false,
        }),
      );
      couponsService.validateCoupon.mockResolvedValueOnce({
        _id: new Types.ObjectId(),
        type: 'FIXED',
        value: 500000,
      });
      orderModel.create.mockImplementationOnce(async (docs: any[]) => docs);

      const zeroOrder = await controller.create(
        {
          items: [{ productId: pid.toString(), quantity: 2 }],
          customerInfo: { name: 'Khách' } as any,
          paymentMethod: 'BANK',
          couponCodes: [' freeall ', 'FREEALL'],
        },
        {} as any,
      );
      expect(zeroOrder.shippingFee).toBe(30000);
      expect(zeroOrder.discountAmount).toBe(230000);
      expect(zeroOrder.totalAmount).toBe(0);
      expect(zeroOrder.status).toBe(OrderStatus.CONFIRMED);
      expect(zeroOrder.paymentStatus).toBe(PaymentStatus.PAID);
    });

    it('rejects invalid quantities, discontinued products, and insufficient stock during create', async () => {
      await expect(
        service.create(
          {
            items: [{ productId: 'p1', quantity: 0 }],
            customerInfo: {} as any,
            paymentMethod: 'COD',
          } as any,
          { userId: 'u1' },
        ),
      ).rejects.toThrow('Số lượng sản phẩm không hợp lệ');

      productModel.findById.mockReturnValueOnce(
        makeChain({ name: 'Ngừng Bán', isDeleted: true, isAvailable: false }),
      );
      await expect(
        service.create(
          {
            items: [{ productId: 'p1', quantity: 1 }],
            customerInfo: {} as any,
            paymentMethod: 'COD',
          } as any,
          { userId: 'u1' },
        ),
      ).rejects.toThrow('ngừng kinh doanh');

      productModel.findById.mockReturnValueOnce(
        makeChain({
          name: 'Sầu Riêng',
          isDeleted: false,
          isAvailable: true,
          stock: 1,
        }),
      );
      await expect(
        service.create(
          {
            items: [{ productId: 'p1', quantity: 3 }],
            customerInfo: {} as any,
            paymentMethod: 'COD',
          } as any,
          { userId: 'u1' },
        ),
      ).rejects.toThrow('không đủ hàng');
    });

    it('handles order search, ownership checks, status transitions, and transactional cancellation rollback', async () => {
      const oid = new Types.ObjectId().toHexString();
      orderModel.find.mockReturnValueOnce(makeChain([{ _id: oid }]));
      orderModel.countDocuments.mockResolvedValueOnce(1);
      const list = await controller.findAll(1, 10, oid);
      expect(list.total).toBe(1);

      await expect(service.findOne('not-valid')).rejects.toThrow(
        BadRequestException,
      );

      orderModel.findById.mockReturnValueOnce(makeChain(null));
      await expect(
        controller.findOne(oid, { user: { userId: 'u1', role: 'Customer' } } as any),
      ).rejects.toThrow(NotFoundException);

      orderModel.findById.mockReturnValueOnce(
        makeChain({ _id: oid, userId: 'owner-1' }),
      );
      await expect(
        controller.findOne(oid, {
          user: { userId: 'intruder-2', role: 'Customer' },
        } as any),
      ).rejects.toThrow(ForbiddenException);

      orderModel.findById.mockReturnValueOnce(
        makeChain({ _id: oid, userId: 'owner-1' }),
      );
      await expect(
        controller.findOne(oid, {
          user: { userId: 'admin-1', role: { name: 'Admin' } },
        } as any),
      ).resolves.toMatchObject({ _id: oid });

      orderModel.find.mockReturnValue(makeChain([{ _id: oid }]));
      await expect(
        controller.findByUser({ userId: 'owner-1' } as any),
      ).resolves.toHaveLength(1);
      await expect(
        controller.getAllOrdersByUserId('owner-1'),
      ).resolves.toHaveLength(1);

      await expect(
        controller.updateStatus(oid, 'INVALID_STATE', {
          user: { userId: 'admin-1' },
        } as any),
      ).rejects.toThrow('Trạng thái không hợp lệ');

      orderModel.findById.mockReturnValueOnce({
        lean: () => Promise.resolve({ _id: oid, status: OrderStatus.CANCELLED }),
      });
      orderModel.findOneAndUpdate.mockResolvedValueOnce(null);
      await expect(
        service.updateStatus(oid, OrderStatus.SHIPPING, { userId: 'admin-1' }),
      ).rejects.toThrow('Không thể mở lại đơn đã hủy');

      orderModel.findById.mockReturnValueOnce({
        lean: () => Promise.resolve({ _id: oid, status: OrderStatus.PENDING }),
      });
      orderModel.findOneAndUpdate.mockResolvedValueOnce({
        _id: oid,
        status: OrderStatus.SHIPPING,
      });
      const progressed = await controller.updateStatus(
        oid,
        OrderStatus.SHIPPING,
        { user: { userId: 'admin-1' } } as any,
      );
      expect(progressed.newData?.status).toBe(OrderStatus.SHIPPING);

      await expect(service.cancelOrder(oid, {})).rejects.toThrow(
        'Thiếu thông tin khách hàng',
      );

      const prodId = new Types.ObjectId();
      const customerId = new Types.ObjectId().toHexString();
      orderModel.findOneAndUpdate.mockReturnValueOnce({
        lean: () =>
          Promise.resolve({
            _id: oid,
            items: [{ productId: prodId, quantity: 2 }],
            appliedCoupons: [{ code: 'SALE10' }],
          }),
      });
      orderModel.findById.mockReturnValueOnce(
        makeChain({ _id: oid, status: OrderStatus.CANCELLED }),
      );

      const cancelled = await controller.cancelOrder(oid, {
        user: { userId: customerId },
      } as any);
      expect(inventoryService.adjustStock).toHaveBeenCalledWith(
        prodId.toString(),
        2,
        InventoryType.RETURN,
        expect.stringContaining('Khách hàng tự hủy'),
        { userId: customerId },
        oid,
        undefined,
        undefined,
        { tx: 1 },
      );
      expect(couponsService.decrementUsage).toHaveBeenCalledWith('SALE10', {
        tx: 1,
      });
      expect(cancelled.newData?.status).toBe(OrderStatus.CANCELLED);

      orderModel.findOneAndUpdate.mockReturnValueOnce({
        lean: () => Promise.resolve(null),
      });
      await expect(
        controller.adminCancel(oid, { user: { userId: 'admin-1' } } as any),
      ).rejects.toThrow('không thể hủy');

      orderModel.findById.mockReturnValueOnce({
        lean: () => Promise.resolve({ _id: oid, paymentStatus: 'UNPAID' }),
      });
      orderModel.findByIdAndUpdate.mockResolvedValueOnce({
        _id: oid,
        paymentStatus: 'PAID',
      });
      const paid = await controller.updatePaymentStatus(oid, 'PAID', {
        user: { userId: 'admin-1' },
      } as any);
      expect(paid.newData?.paymentStatus).toBe('PAID');
    });
  });

  describe('InventoryService, InventoryController & WebhookService', () => {
    it('adjusts stock atomically across SALE, DAMAGED, IMPORT, and RETURN and queries logs', async () => {
      const logModel = {
        create: jest.fn(),
        find: jest.fn(),
        countDocuments: jest.fn(),
      };
      const productModel = {
        findOneAndUpdate: jest.fn(),
        findById: jest.fn(),
        updateOne: jest.fn(),
      };
      const invService = new InventoryService(
        logModel as any,
        productModel as any,
      );
      const invCtrl = new InventoryController(invService);

      await expect(
        invService.adjustStock('p1', 0, InventoryType.IMPORT, 'bad', {}),
      ).rejects.toThrow(BadRequestException);

      productModel.findOneAndUpdate.mockResolvedValueOnce(null);
      productModel.findById.mockResolvedValueOnce(null);
      await expect(
        invCtrl.discardGoods(
          { productId: 'p1', quantity: 5, reason: 'Hỏng' } as any,
          { user: { userId: 'u1' } },
        ),
      ).rejects.toThrow('Sản phẩm không tồn tại');

      productModel.findOneAndUpdate.mockResolvedValueOnce(null);
      productModel.findById.mockResolvedValueOnce({ stock: 2, isDeleted: false });
      await expect(
        invService.adjustStock('p1', -5, InventoryType.SALE, 'Bán', {}),
      ).rejects.toThrow('Không đủ hàng để xuất');

      productModel.findOneAndUpdate.mockResolvedValueOnce({
        _id: 'p1',
        stock: 15,
      });
      const imported = await invCtrl.importGoods(
        {
          productId: 'p1',
          quantity: 10,
          supplierId: 'sup-1',
          referenceCode: 'IMP-01',
        } as any,
        { user: { userId: 'staff-1', email: 's@ff.vn', role: 'Staff' } },
      );
      expect(imported.stock).toBe(15);

      productModel.findOneAndUpdate.mockResolvedValueOnce({
        _id: 'p1',
        stock: 17,
        sold: 5,
      });
      const returned = await invService.adjustStock(
        'p1',
        2,
        InventoryType.RETURN,
        'Hoàn hàng',
        {},
        'ord-1',
        undefined,
        undefined,
        { tx: 1 } as any,
      );
      expect(returned.sold).toBe(3);
      expect(productModel.updateOne).toHaveBeenCalledWith(
        { _id: 'p1', sold: { $gte: 2 } },
        { $inc: { sold: -2 } },
        { session: { tx: 1 } },
      );

      const oid = new Types.ObjectId().toHexString();
      logModel.find.mockReturnValueOnce(makeChain([{ referenceCode: 'IMP-01' }]));
      logModel.countDocuments.mockResolvedValueOnce(1);
      const history = await invCtrl.getAllLogs(1, 10, oid);
      expect(history.total).toBe(1);

      logModel.find.mockReturnValueOnce(makeChain([{ productId: 'p1' }]));
      await expect(invService.getHistoryByProduct('p1')).resolves.toHaveLength(1);
    });

    it('reconciles SePay webhooks idempotently and guards against suffix collisions and underpayments', async () => {
      const orderModel = {
        findOne: jest.fn(),
        find: jest.fn(),
        findOneAndUpdate: jest.fn(),
      };
      const transModel = {
        findOne: jest.fn(),
        create: jest.fn(),
      };
      const webhookService = new WebhookService(
        orderModel as any,
        transModel as any,
      );

      transModel.findOne.mockResolvedValueOnce({ transactionId: 101 });
      await expect(
        webhookService.handleSepayWebhook({ id: 101 } as any),
      ).resolves.toEqual({ success: true, message: 'Already processed' });

      transModel.findOne.mockResolvedValue(null);
      transModel.create.mockRejectedValueOnce({ code: 11000 });
      await expect(
        webhookService.handleSepayWebhook({ id: 102 } as any),
      ).resolves.toEqual({ success: true, message: 'Already processed' });

      transModel.create.mockResolvedValue({});
      await expect(
        webhookService.handleSepayWebhook({
          id: 103,
          transferType: 'out',
        } as any),
      ).resolves.toBeUndefined();

      await expect(
        webhookService.handleSepayWebhook({
          id: 104,
          transferType: 'in',
          content: 'CHUYEN KHOAN KHONG MA',
        } as any),
      ).resolves.toEqual({ success: true });

      const o1 = new Types.ObjectId('65f000000000000000abcdef');
      const o2 = new Types.ObjectId('65f111111111111111abcdef');
      orderModel.find.mockReturnValueOnce({
        select: () =>
          Promise.resolve([
            { _id: o1, totalAmount: 100000 },
            { _id: o2, totalAmount: 100000 },
          ]),
      });
      await webhookService.handleSepayWebhook({
        id: 105,
        transferType: 'in',
        content: 'THANHTOAN abcdef',
        transferAmount: 100000,
      } as any);
      expect(orderModel.findOneAndUpdate).not.toHaveBeenCalled();

      orderModel.findOne.mockResolvedValueOnce({
        _id: o1,
        totalAmount: 250000,
        status: 'PENDING',
      });
      await webhookService.handleSepayWebhook({
        id: 106,
        transferType: 'in',
        content: `DH ${o1.toHexString()}`,
        transferAmount: 200000,
      } as any);
      expect(orderModel.findOneAndUpdate).not.toHaveBeenCalled();

      orderModel.findOne.mockResolvedValueOnce({
        _id: o1,
        totalAmount: 250000,
        status: 'PENDING',
      });
      await webhookService.handleSepayWebhook({
        id: 107,
        transferType: 'in',
        content: `DH ${o1.toHexString()}`,
        transferAmount: 250000,
      } as any);
      expect(orderModel.findOneAndUpdate).toHaveBeenCalledWith(
        {
          _id: o1,
          status: 'PENDING',
          totalAmount: { $lte: 250000 },
        },
        {
          $set: {
            status: 'CONFIRMED',
            paymentStatus: 'PAID',
            transactionId: '107',
          },
        },
        { new: true },
      );
    });
  });
});
