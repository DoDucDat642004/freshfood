import type { QueryFilter } from 'mongoose';
import { getErrorCodeAndMessage, isMongoDuplicateKeyError, RequestActor } from 'src/common/interfaces/request-actor.interface';
import { OrderItem } from './entities/order.entity';
import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, isValidObjectId, Model, Types } from 'mongoose';
import { Order, OrderDocument } from './entities/order.entity';
import { CreateOrderDto } from './dtos/create-order.dto';
import { Product, ProductDocument } from '../products/entities/product.entity';
import { InventoryService } from 'src/inventory/inventory.service';
import { CouponsService } from '../coupons/coupons.service';
import { OrderStatus } from './enums/order_status.enum';
import { PaymentStatus } from './enums/payment_status.enum';
import { InventoryType } from 'src/inventory/enums/inventory_type.enum';
import { escapeRegex } from 'src/common/utils/regex.util';

@Injectable()
export class OrdersService {
  constructor(
    @InjectModel(Order.name) private orderModel: Model<OrderDocument>,
    @InjectModel(Product.name) private productModel: Model<ProductDocument>,
    @Inject(forwardRef(() => InventoryService))
    private inventoryService: InventoryService,
    private couponsService: CouponsService,
  ) {}

  private isTransactionUnsupportedError(err: unknown): boolean {
    const { code, message: msg } = getErrorCodeAndMessage(err);
    return (
      code === 20 ||
      msg.includes('Transaction numbers are only allowed on a replica set') ||
      msg.includes('transactions are not supported')
    );
  }

  async create(
    createOrderDto: CreateOrderDto,
    actor: RequestActor,
    idempotencyKeyHeader?: string,
  ) {
    const { items, customerInfo, paymentMethod, couponCodes } = createOrderDto;
    if (!items || items.length === 0) {
      throw new BadRequestException('Đơn hàng phải có ít nhất 1 sản phẩm');
    }

    const idemKey = (
      idempotencyKeyHeader ||
      createOrderDto.idempotencyKey ||
      ''
    ).trim();

    if (idemKey && typeof this.orderModel.findOne === 'function') {
      const existingQuery: QueryFilter<OrderDocument> = { idempotencyKey: idemKey };
      existingQuery.userId = actor?.userId ?? null;
      const existingOrder = await this.orderModel.findOne(existingQuery);
      if (existingOrder) {
        return existingOrder;
      }
    }

    try {
      return await this.inTransaction((session) =>
        this.executeCreateFlow(
          items,
          customerInfo,
          paymentMethod,
          couponCodes,
          actor,
          idemKey || undefined,
          session,
        ),
      );
    } catch (error: unknown) {
      if (isMongoDuplicateKeyError(error) && idemKey) {
        const existing = await this.orderModel.findOne({
          idempotencyKey: idemKey,
          userId: actor?.userId ?? null,
        });
        if (existing) return existing;
      }
      throw error;
    }
  }

  private async inTransaction<T>(work: (session: ClientSession) => Promise<T>) {
    try {
      return await this.orderModel.db.transaction(work);
    } catch (error) {
      if (this.isTransactionUnsupportedError(error)) {
        throw new ServiceUnavailableException(
          'Cần MongoDB replica set để cập nhật đơn hàng và tồn kho an toàn.',
        );
      }
      throw error;
    }
  }

  private async executeCreateFlow(
    items: CreateOrderDto['items'],
    customerInfo: CreateOrderDto['customerInfo'],
    paymentMethod: string,
    couponCodes: string[] | undefined,
    actor: RequestActor,
    idempotencyKey: string | undefined,
    session: ClientSession,
  ) {
    let subTotal = 0;
    const orderItems: OrderItem[] = [];
    const orderId = new Types.ObjectId();
    const normalizedActor = {
      userId: actor?.userId || 'Unknown',
      email: actor?.email || 'Unknown',
      role: actor?.role || 'Unknown',
    };

    for (const item of items) {
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        throw new BadRequestException('Số lượng sản phẩm không hợp lệ');
      }

      const product = await this.productModel
        .findById(item.productId)
        .session(session);
      if (!product) {
        throw new BadRequestException(
          `Sản phẩm ID ${item.productId} không tồn tại`,
        );
      }
      if (product.isDeleted || !product.isAvailable) {
        throw new BadRequestException(
          `Sản phẩm ${product.name} đã ngừng kinh doanh`,
        );
      }
      if (product.stock < item.quantity) {
        throw new BadRequestException(
          `Sản phẩm ${product.name} không đủ hàng (Còn: ${product.stock})`,
        );
      }

      await this.inventoryService.adjustStock(
        item.productId,
        -item.quantity,
        InventoryType.SALE,
        `Bán hàng cho đơn #${orderId}`,
        normalizedActor,
        orderId.toString(),
        undefined,
        undefined,
        session,
      );
      subTotal += product.price * item.quantity;
      orderItems.push({
        productId: product._id,
        sku: product.sku || 'N/A',
        productName: product.name,
        productImage: product.images?.[0] || product.thumbnail || '',
        quantity: item.quantity,
        price: product.price,
        originalPrice: product.originalPrice || product.price,
      });
    }

    let discountAmount = 0;
    const usedCouponsList: Array<{
      code: string;
      discountValue: number;
      couponId?: Types.ObjectId;
    }> = [];

    if (couponCodes && couponCodes.length > 0) {
      const uniqueCodes = [
        ...new Set(
          couponCodes
            .map((c) => c?.trim().toUpperCase())
            .filter((c): c is string => Boolean(c)),
        ),
      ];

      for (const code of uniqueCodes) {
        const coupon = await this.couponsService.validateCoupon(
          code,
          subTotal,
          session,
        );
        const currentDiscount =
          coupon.type === 'PERCENT'
            ? (subTotal * coupon.value) / 100
            : coupon.value;

        await this.couponsService.incrementUsage(code, session);

        discountAmount += currentDiscount;
        usedCouponsList.push({
          code,
          discountValue: currentDiscount,
          couponId: coupon._id,
        });
      }
    }

    const shippingFee = this.calculateShippingFee(subTotal);
    const maxDiscount = subTotal + shippingFee;
    if (discountAmount > maxDiscount) discountAmount = maxDiscount;

    const finalTotal = Math.max(0, subTotal + shippingFee - discountAmount);
    const status =
      finalTotal === 0 ? OrderStatus.CONFIRMED : OrderStatus.PENDING;
    const paymentStatus =
      finalTotal === 0 ? PaymentStatus.PAID : PaymentStatus.UNPAID;

    const orderDoc = {
      _id: orderId,
      userId: actor?.userId || undefined,
      idempotencyKey,
      customerInfo,
      items: orderItems,
      status,
      paymentMethod,
      paymentStatus,
      history: [
        {
          status,
          timestamp: new Date(),
          note: 'Đơn hàng mới được khởi tạo',
          updatedBy: actor?.userId || undefined,
        },
      ],
      subTotal,
      shippingFee,
      discountAmount,
      coupons: usedCouponsList,
      totalAmount: finalTotal,
    };

    const [created] = await this.orderModel.create([orderDoc], {
      session,
    });
    return created;
  }

  private calculateShippingFee(subTotal: number): number {
    const FREE_SHIP_THRESHOLD = 500000;
    const BASE_FEE = 30000;
    return subTotal >= FREE_SHIP_THRESHOLD ? 0 : BASE_FEE;
  }

  async findAll(page: number = 1, limit: number = 10, keyword?: string) {
    const filter: QueryFilter<OrderDocument> = {};

    if (keyword && keyword.trim() !== '') {
      const trimmed = keyword.trim();
      const regex = new RegExp(escapeRegex(trimmed), 'i');
      const numKeyword = Number(trimmed);

      const orQuery: QueryFilter<OrderDocument>[] = [
        { 'customerInfo.name': regex },
        { 'customerInfo.phone': regex },
        { 'customerInfo.address.city': regex },
        { status: regex },
        { 'items.productName': regex },
      ];

      if (!isNaN(numKeyword)) {
        orQuery.push({ totalAmount: numKeyword });
      }

      if (isValidObjectId(trimmed)) {
        orQuery.push({ _id: trimmed });
      }

      filter.$or = orQuery;
    }

    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.orderModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .exec(),
      this.orderModel.countDocuments(filter),
    ]);

    return {
      data,
      total,
      page,
      lastPage: Math.ceil(total / limit),
    };
  }

  async findOne(id: string) {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('ID đơn hàng không hợp lệ');
    }
    return this.orderModel.findById(id).exec();
  }

  async findByUser(userId: string) {
    return this.orderModel.find({ userId }).sort({ createdAt: -1 }).exec();
  }

  async updateStatus(id: string, status: string, actor: RequestActor) {
    if (status === OrderStatus.CANCELLED)
      return this.adminCancelOrder(id, actor);
    if (!Object.values(OrderStatus).includes(status as OrderStatus)) {
      throw new BadRequestException('Trạng thái không hợp lệ');
    }
    const oldOrder = await this.orderModel.findById(id).lean();
    if (!oldOrder) throw new BadRequestException('Đơn hàng không tồn tại');

    const updateOrder = await this.orderModel.findOneAndUpdate(
      { _id: id, status: { $ne: OrderStatus.CANCELLED } },
      {
        status,
        $push: {
          history: {
            status,
            updatedBy: actor?.userId,
            timestamp: new Date(),
            note: 'Cập nhật bởi Admin',
          },
        },
      },
      { returnDocument: 'after' },
    );

    if (!updateOrder)
      throw new BadRequestException('Không thể mở lại đơn đã hủy');
    return {
      oldData: oldOrder,
      newData: updateOrder,
    };
  }

  async cancelOrder(orderId: string, actor: RequestActor) {
    if (!actor?.userId)
      throw new BadRequestException('Thiếu thông tin khách hàng');
    return this.cancelInTransaction(orderId, actor, false);
  }

  async adminCancelOrder(orderId: string, actor: RequestActor) {
    return this.cancelInTransaction(orderId, actor, true);
  }

  private cancelInTransaction(orderId: string, actor: RequestActor, admin: boolean) {
    return this.inTransaction(async (session) => {
      const reason = admin ? 'Admin hủy đơn' : 'Khách hàng tự hủy';
      const oldOrder = await this.orderModel
        .findOneAndUpdate(
          {
            _id: orderId,
            ...(admin
              ? {}
              : {
                  userId: isValidObjectId(actor.userId)
                    ? {
                        $in: [
                          String(actor.userId),
                          new Types.ObjectId(actor.userId),
                        ],
                      }
                    : actor.userId,
                }),
            status: admin
              ? { $nin: [OrderStatus.COMPLETED, OrderStatus.CANCELLED] }
              : { $in: [OrderStatus.PENDING, OrderStatus.CONFIRMED] },
          },
          {
            $set: { status: OrderStatus.CANCELLED, cancelReason: reason },
            $push: {
              history: {
                status: OrderStatus.CANCELLED,
                updatedBy: actor?.userId,
                timestamp: new Date(),
                note: reason,
              },
            },
          },
          { returnDocument: 'before', session },
        )
        .lean();
      if (!oldOrder) {
        throw new BadRequestException(
          'Đơn hàng không tồn tại hoặc không thể hủy.',
        );
      }

      for (const item of oldOrder.items) {
        await this.inventoryService.adjustStock(
          item.productId.toString(),
          item.quantity,
          InventoryType.RETURN,
          reason + ' #' + orderId,
          actor,
          orderId,
          undefined,
          undefined,
          session,
        );
      }
      const coupons = oldOrder.coupons?.length
        ? oldOrder.coupons
        : ((oldOrder as { appliedCoupons?: { code: string }[] })
            .appliedCoupons ?? []);
      for (const coupon of coupons) {
        if (coupon.code)
          await this.couponsService.decrementUsage(coupon.code, session);
      }
      const newOrder = await this.orderModel.findById(orderId).session(session);
      return { oldData: oldOrder, newData: newOrder };
    });
  }

  async getAllOrdersByUserId(userId: string) {
    return this.orderModel.find({ userId }).sort({ createdAt: -1 }).exec();
  }

  async updatePaymentStatus(id: string, paymentStatus: string, _actor: RequestActor) {
    const oldOrder = await this.orderModel.findById(id).lean();
    if (!oldOrder) throw new BadRequestException('Đơn hàng không tồn tại');

    const newOrder = await this.orderModel.findByIdAndUpdate(
      id,
      { paymentStatus },
      { new: true },
    );

    return {
      oldData: oldOrder,
      newData: newOrder,
    };
  }
}
