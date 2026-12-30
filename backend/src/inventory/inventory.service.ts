import type { QueryFilter } from 'mongoose';
import { RequestActor } from 'src/common/interfaces/request-actor.interface';
import { BadRequestException, Injectable } from '@nestjs/common';
import { Product, ProductDocument } from 'src/products/entities/product.entity';
import { ClientSession, isValidObjectId, Model } from 'mongoose';
import { InjectModel } from '@nestjs/mongoose';
import {
  InventoryLog,
  InventoryLogDocument,
} from './entities/inventory.entity';
import { InventoryType } from './enums/inventory_type.enum';
import { escapeRegex } from 'src/common/utils/regex.util';

@Injectable()
export class InventoryService {
  constructor(
    @InjectModel(InventoryLog.name)
    private logModel: Model<InventoryLogDocument>,
    @InjectModel(Product.name) private productModel: Model<ProductDocument>,
  ) {}

  async adjustStock(
    productId: string,
    quantity: number,
    type: InventoryType,
    reason: string,
    actor: RequestActor,
    orderId?: string,
    supplierId?: string,
    referenceCode?: string,
    session?: ClientSession,
  ) {
    if (!Number.isFinite(quantity) || quantity === 0) {
      throw new BadRequestException('Số lượng điều chỉnh tồn kho không hợp lệ');
    }

    const absQty = Math.abs(quantity);
    const sessionOpts = session ? { session } : {};
    let updatedProduct: ProductDocument | null = null;

    if (quantity < 0) {
      const incFields: Record<string, number> = { stock: quantity };
      if (type === InventoryType.SALE) {
        incFields.sold = absQty;
      }

      updatedProduct = await this.productModel.findOneAndUpdate(
        {
          _id: productId,
          isDeleted: { $ne: true },
          stock: { $gte: absQty },
        },
        { $inc: incFields },
        { returnDocument: 'after', ...sessionOpts },
      );

      if (!updatedProduct) {
        const query = this.productModel.findById(productId);
        const existing =
          session && typeof query?.session === 'function'
            ? await query.session(session)
            : await query;

        if (!existing || existing.isDeleted) {
          throw new BadRequestException('Sản phẩm không tồn tại');
        }
        throw new BadRequestException(
          `Không đủ hàng để xuất (Tồn hiện tại: ${existing.stock}, Yêu cầu xuất: ${absQty})`,
        );
      }
    } else {
      updatedProduct = await this.productModel.findOneAndUpdate(
        { _id: productId, isDeleted: { $ne: true } },
        { $inc: { stock: quantity } },
        { returnDocument: 'after', ...sessionOpts },
      );

      if (!updatedProduct) {
        throw new BadRequestException('Sản phẩm không tồn tại');
      }

      if (
        type === InventoryType.RETURN &&
        (updatedProduct.sold ?? 0) > 0 &&
        typeof this.productModel.updateOne === 'function'
      ) {
        const soldDecrement = Math.min(quantity, updatedProduct.sold || 0);
        if (soldDecrement > 0) {
          await this.productModel.updateOne(
            { _id: productId, sold: { $gte: soldDecrement } },
            { $inc: { sold: -soldDecrement } },
            sessionOpts,
          );
          updatedProduct.sold = Math.max(0, (updatedProduct.sold || 0) - soldDecrement);
        }
      }
    }

    const code = referenceCode || `${type}-${Date.now()}`;
    const logEntry = {
      productId,
      type,
      change: quantity,
      currentStock: updatedProduct.stock,
      reason,
      orderId: orderId || undefined,
      supplierId: supplierId || undefined,
      referenceCode: code,
      actor: {
        userId: actor?.userId || 'System',
        email: actor?.email || 'System',
        role: typeof actor?.role === 'object' ? actor.role?.name || 'System' : actor?.role || 'System',
      },
    };

    if (session) {
      await this.logModel.create([logEntry], { session });
    } else {
      await this.logModel.create(logEntry);
    }

    return updatedProduct;
  }

  async getAllHistory(page: number, limit: number, keyword: string) {
    const skip = (page - 1) * limit;
    const filter: QueryFilter<InventoryLogDocument> = {};

    if (keyword && keyword.trim() !== '') {
      const regex = new RegExp(escapeRegex(keyword.trim()), 'i');
      const orConditions: QueryFilter<InventoryLogDocument>[] = [
        { referenceCode: { $regex: regex } },
        { reason: { $regex: regex } },
        { type: { $regex: regex } },
        { 'actor.email': { $regex: regex } },
      ];

      if (isValidObjectId(keyword)) {
        orConditions.push(
          { _id: keyword },
          { productId: keyword },
          { orderId: keyword },
          { supplierId: keyword },
        );
      }

      filter.$or = orConditions;
    }

    const [data, total] = await Promise.all([
      this.logModel
        .find(filter)
        .populate('productId', 'name sku image')
        .populate('supplierId', 'name email phone')
        .populate('orderId', '_id totalAmount status')
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .exec(),
      this.logModel.countDocuments(filter),
    ]);

    return {
      data,
      total,
      page,
      lastPage: Math.ceil(total / limit),
    };
  }

  async getHistoryByProduct(productId: string) {
    return this.logModel
      .find({ productId })
      .sort({ createdAt: -1, _id: -1 })
      .populate('actor', 'name')
      .exec();
  }
}
