import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { OrdersService } from './orders.service';
import { Order } from './entities/order.entity';
import { Product } from '../products/entities/product.entity';
import { InventoryService } from 'src/inventory/inventory.service';
import { CouponsService } from '../coupons/coupons.service';

describe('OrdersService', () => {
  let service: OrdersService;
  const orderModel = {
    create: jest.fn(),
    db: { transaction: (work: any) => work({}) },
  };
  const loadProduct = jest.fn();
  const productModel = { findById: () => ({ session: loadProduct }) };
  const inventoryService = { adjustStock: jest.fn() };
  const couponsService = {
    validateCoupon: jest.fn(),
    incrementUsage: jest.fn(),
  };

  beforeEach(async () => {
    orderModel.create.mockReset();
    loadProduct.mockReset();
    inventoryService.adjustStock.mockReset();
    couponsService.validateCoupon.mockReset();
    couponsService.incrementUsage.mockReset();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: getModelToken(Order.name), useValue: orderModel },
        { provide: getModelToken(Product.name), useValue: productModel },
        { provide: InventoryService, useValue: inventoryService },
        { provide: CouponsService, useValue: couponsService },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  it('rejects order creation when product does not exist', async () => {
    loadProduct.mockResolvedValue(null);
    await expect(
      service.create(
        {
          items: [{ productId: 'missing-id', quantity: 1 }],
          customerInfo: {} as any,
          paymentMethod: 'COD',
        } as any,
        { userId: 'u1' },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('creates order with shipping fee and inventory deduction', async () => {
    const prodId = new Types.ObjectId();
    loadProduct.mockResolvedValue({
      _id: prodId,
      name: 'Organic Carrot',
      sku: 'CAR-1',
      price: 100000,
      stock: 5,
      isDeleted: false,
      isAvailable: true,
      images: ['carrot.jpg'],
    });
    inventoryService.adjustStock.mockResolvedValue({});
    orderModel.create.mockImplementation(async (doc) => doc);

    const created = await service.create(
      {
        items: [{ productId: prodId.toString(), quantity: 2 }],
        customerInfo: { name: 'Lan' } as any,
        paymentMethod: 'COD',
      } as any,
      { userId: new Types.ObjectId().toString(), email: 'lan@example.com' },
    );

    expect(inventoryService.adjustStock).toHaveBeenCalledTimes(1);
    expect(created.subTotal).toBe(200000);
    expect(created.shippingFee).toBe(30000);
    expect(created.totalAmount).toBe(230000);
  });
});
