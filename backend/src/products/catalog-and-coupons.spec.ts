import 'reflect-metadata';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Types } from 'mongoose';
import { ProductsService } from './products.service';
import { ProductsController } from './products.controller';
import { CreateProductDto } from './dtos/create-product.dto';
import { CouponsService } from 'src/coupons/coupons.service';
import { CouponsController } from 'src/coupons/coupons.controller';
import { InventoryType } from 'src/inventory/enums/inventory_type.enum';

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

describe('Products, CreateProductDto & Coupons Domain Logic', () => {
  describe('CreateProductDto class-validator contract', () => {
    it('validates nested nutrition entries, numeric bounds, and MongoId references', () => {
      const validCat = new Types.ObjectId().toHexString();
      const validSupplier = new Types.ObjectId().toHexString();
      const validDto = plainToInstance(CreateProductDto, {
        name: 'Táo Envy Mỹ',
        price: 185000,
        category: validCat,
        supplier: validSupplier,
        stock: 25,
        originalPrice: 210000,
        tags: ['organic', 'imported'],
        images: ['https://cdn.example.com/apple.jpg'],
        nutrition: [{ label: 'Vitamin C', value: '14mg' }],
        isAvailable: true,
      });
      expect(validateSync(validDto)).toHaveLength(0);

      const invalidDto = plainToInstance(CreateProductDto, {
        name: '',
        price: -50,
        category: 'not-an-object-id',
        supplier: 'bad-supplier',
        tags: [123],
      });
      const errors = validateSync(invalidDto).map((e) => e.property);
      expect(errors).toEqual(
        expect.arrayContaining(['name', 'price', 'category', 'supplier', 'tags']),
      );
    });
  });

  describe('ProductsService & ProductsController', () => {
    let productModel: Record<string, jest.Mock>;
    let categoryModel: { findOne: jest.Mock };
    let inventoryService: { adjustStock: jest.Mock };
    let service: ProductsService;
    let controller: ProductsController;

    beforeEach(() => {
      productModel = {
        create: jest.fn(),
        find: jest.fn(),
        countDocuments: jest.fn(),
        findById: jest.fn(),
        findOne: jest.fn(),
        findByIdAndUpdate: jest.fn(),
      };
      categoryModel = { findOne: jest.fn() };
      inventoryService = { adjustStock: jest.fn() };
      service = new ProductsService(
        productModel as any,
        categoryModel as any,
        inventoryService as any,
      );
      controller = new ProductsController(service);
    });

    it('creates product and records initial inventory import log', async () => {
      const pid = new Types.ObjectId();
      const sid = new Types.ObjectId().toHexString();
      productModel.create.mockResolvedValue({ _id: pid, name: 'Rau Cải' });

      const created = await controller.create(
        {
          name: 'Rau Cải',
          price: 25000,
          category: new Types.ObjectId().toHexString(),
          stock: 40,
          supplier: sid,
          sku: 'VEG-01',
        },
        { user: { userId: 'admin-1', email: 'a@ff.vn', role: 'Admin' } },
      );

      expect(created._id).toEqual(pid);
      expect(inventoryService.adjustStock).toHaveBeenCalledWith(
        pid.toString(),
        40,
        InventoryType.IMPORT,
        'Khởi tạo sản phẩm mới',
        { userId: 'admin-1', email: 'a@ff.vn', role: 'Admin' },
        undefined,
        sid,
        'VEG-01',
      );
    });

    it('filters catalog by role, numeric keyword, price range, rating, category, and sort modes', async () => {
      const catId = new Types.ObjectId();
      categoryModel.findOne.mockResolvedValueOnce(null);

      const emptyRes = await controller.findAll(
        1,
        10,
        '15000',
        10000,
        50000,
        4,
        'Trái cây ngoại',
        'price_asc',
        {},
      );
      expect(emptyRes).toEqual({ data: [], total: 0, page: 1, lastPage: 0 });

      categoryModel.findOne.mockResolvedValue({ _id: catId });
      const chain = makeChain([{ name: 'Cam Sành', price: 30000 }]);
      productModel.find.mockReturnValue(chain);
      productModel.countDocuments.mockResolvedValue(1);

      for (const sortMode of ['price_asc', 'price_desc', 'oldest', 'best_selling']) {
        await controller.findAll(
          2,
          5,
          '30000',
          20000,
          40000,
          4.5,
          'Trái cây',
          sortMode,
          { user: { role: { name: 'Admin' } } },
        );
      }

      const lastFilter = productModel.find.mock.calls.at(-1)?.[0];
      expect(lastFilter.isAvailable).toBeUndefined();
      expect(lastFilter.price).toEqual({ $gte: 20000, $lte: 40000 });
      expect(lastFilter.rating).toEqual({ $gte: 4.5 });
      expect(lastFilter.category).toEqual(catId);
      expect(lastFilter.$or).toEqual(
        expect.arrayContaining([{ price: 30000 }, { stock: 30000 }]),
      );
    });

    it('supports findOne by ObjectId and slug, findOnSale, update audit diff, and soft remove', async () => {
      const pid = new Types.ObjectId().toHexString();
      productModel.findById.mockReturnValueOnce(makeChain(null));
      await expect(controller.findOne(pid)).rejects.toThrow(NotFoundException);

      productModel.findById.mockReturnValueOnce(
        makeChain({ _id: pid, name: 'Dâu Tây' }),
      );
      await expect(controller.findOne(pid)).resolves.toMatchObject({
        name: 'Dâu Tây',
      });

      productModel.findOne.mockReturnValueOnce(
        makeChain({ slug: 'dau-tay-da-lat', name: 'Dâu Tây Đà Lạt' }),
      );
      await expect(controller.findOne('dau-tay-da-lat')).resolves.toMatchObject({
        slug: 'dau-tay-da-lat',
      });

      productModel.find.mockReturnValueOnce(makeChain([{ name: 'Sale Item' }]));
      productModel.countDocuments.mockResolvedValueOnce(1);
      const sale = await controller.findOnSale(1, 12);
      expect(sale.total).toBe(1);
      expect(productModel.find.mock.calls[0][0].$expr).toEqual({
        $lt: ['$price', '$originalPrice'],
      });

      productModel.findById.mockReturnValueOnce({
        lean: () => Promise.resolve({ _id: pid, price: 100 }),
      });
      productModel.findByIdAndUpdate.mockResolvedValueOnce({
        _id: pid,
        price: 120,
      });
      const updated = await controller.update(
        pid,
        { price: 120 } as any,
        { user: { userId: 'u1' } },
      );
      expect(updated).toEqual({
        oldData: { _id: pid, price: 100 },
        newData: { _id: pid, price: 120 },
      });

      productModel.findByIdAndUpdate.mockResolvedValueOnce({
        _id: pid,
        isDeleted: true,
      });
      await expect(controller.remove(pid)).resolves.toMatchObject({
        isDeleted: true,
      });
    });
  });

  describe('CouponsService & CouponsController', () => {
    let couponModel: Record<string, jest.Mock>;
    let service: CouponsService;
    let controller: CouponsController;

    beforeEach(() => {
      couponModel = {
        findOne: jest.fn(),
        create: jest.fn(),
        find: jest.fn(),
        countDocuments: jest.fn(),
        findById: jest.fn(),
        findByIdAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };
      service = new CouponsService(couponModel as any);
      controller = new CouponsController(service);
    });

    it('normalizes coupon codes, prevents duplicates, and lists paginated & active coupons', async () => {
      couponModel.findOne.mockResolvedValueOnce({ code: 'TET2026' });
      await expect(
        controller.create({ code: ' tet2026 ' } as any),
      ).rejects.toThrow(BadRequestException);

      couponModel.findOne.mockResolvedValueOnce(null);
      couponModel.create.mockImplementationOnce(async (doc) => doc);
      const created = await controller.create({
        code: ' fresh50 ',
        value: 50000,
      } as any);
      expect(created.code).toBe('FRESH50');

      couponModel.find.mockReturnValueOnce(makeChain([{ code: 'FRESH50' }]));
      couponModel.countDocuments.mockResolvedValueOnce(1);
      const paged = await controller.findAll(1, 10, 'fresh');
      expect(paged.lastPage).toBe(1);

      couponModel.find.mockReturnValueOnce(makeChain([{ code: 'ACTIVE10' }]));
      const active = await controller.findActive();
      expect(active).toHaveLength(1);
    });

    it('validates ObjectIds and not-found branches on findOne, update, updateActive, and remove', async () => {
      await expect(service.findOne('bad-id')).rejects.toThrow(BadRequestException);
      await expect(controller.update('bad-id', {} as any)).rejects.toThrow(
        BadRequestException,
      );
      await expect(controller.updateActive('bad-id', true)).rejects.toThrow(
        BadRequestException,
      );
      await expect(controller.remove('bad-id')).rejects.toThrow(
        BadRequestException,
      );

      const validId = new Types.ObjectId().toHexString();
      couponModel.findById.mockResolvedValueOnce(null);
      await expect(service.findOne(validId)).rejects.toThrow(NotFoundException);

      couponModel.findById.mockResolvedValueOnce({ _id: validId, code: 'OK' });
      await expect(service.findOne(validId)).resolves.toMatchObject({
        code: 'OK',
      });

      couponModel.findById.mockReturnValueOnce({
        lean: () => Promise.resolve(null),
      });
      await expect(service.update(validId, {})).rejects.toThrow(
        NotFoundException,
      );

      couponModel.findById.mockReturnValueOnce({
        lean: () => Promise.resolve({ _id: validId, code: 'OLD' }),
      });
      couponModel.findByIdAndUpdate.mockResolvedValueOnce({
        _id: validId,
        code: 'NEWCODE',
      });
      const upd = await controller.update(validId, { code: ' newcode ' } as any);
      expect(upd.newData?.code).toBe('NEWCODE');

      couponModel.findById.mockReturnValueOnce({
        lean: () => Promise.resolve({ _id: validId, isActive: true }),
      });
      couponModel.findByIdAndUpdate.mockResolvedValueOnce({
        _id: validId,
        isActive: false,
      });
      const toggled = await controller.updateActive(validId, false);
      expect(toggled.newData?.isActive).toBe(false);

      couponModel.findByIdAndUpdate.mockResolvedValueOnce(null);
      await expect(controller.remove(validId)).rejects.toThrow(NotFoundException);

      couponModel.findByIdAndUpdate.mockResolvedValueOnce({
        _id: validId,
        isDeleted: true,
      });
      await expect(controller.remove(validId)).resolves.toMatchObject({
        isDeleted: true,
      });
    });

    it('enforces expiry, usage limits, minimum order subtotal, and atomic usage counters', async () => {
      couponModel.findOne.mockResolvedValueOnce(null);
      await expect(controller.validate('MISSING%20CODE')).rejects.toThrow(
        'không tồn tại hoặc đã bị khóa',
      );

      couponModel.findOne.mockResolvedValueOnce({
        code: 'EXPIRED',
        expiryDate: new Date(Date.now() - 86400000),
        usageLimit: 10,
        usedCount: 0,
      });
      await expect(service.validateCoupon('expired')).rejects.toThrow('hết hạn');

      couponModel.findOne.mockResolvedValueOnce({
        code: 'MAXED',
        expiryDate: new Date(Date.now() + 86400000),
        usageLimit: 5,
        usedCount: 5,
      });
      await expect(service.validateCoupon('maxed')).rejects.toThrow(
        'hết lượt sử dụng',
      );

      couponModel.findOne.mockResolvedValueOnce({
        code: 'MIN200K',
        expiryDate: new Date(Date.now() + 86400000),
        usageLimit: 0,
        usedCount: 1,
        minOrderValue: 200000,
      });
      await expect(service.validateCoupon('min200k', 150000)).rejects.toThrow(
        'tối thiểu 200000đ',
      );

      const session = { id: 'tx-1' } as any;
      couponModel.findOne.mockReturnValueOnce({
        session: jest.fn().mockResolvedValue({
          code: 'VIP50',
          expiryDate: new Date(Date.now() + 86400000),
          usageLimit: 10,
          usedCount: 2,
          minOrderValue: 100000,
        }),
      });
      const valid = await service.validateCoupon(' vip50 ', 250000, session);
      expect(valid.code).toBe('VIP50');

      couponModel.updateOne.mockResolvedValueOnce({ matchedCount: 0 });
      await expect(service.incrementUsage('vip50', session)).rejects.toThrow(
        'hết lượt sử dụng',
      );

      couponModel.updateOne.mockResolvedValueOnce({ matchedCount: 1 });
      await expect(
        service.incrementUsage('vip50', session),
      ).resolves.toBeUndefined();

      await service.decrementUsage('vip50', session);
      expect(couponModel.updateOne).toHaveBeenLastCalledWith(
        { code: 'VIP50', usedCount: { $gt: 0 } },
        { $inc: { usedCount: -1 } },
        { session },
      );
    });
  });
});
