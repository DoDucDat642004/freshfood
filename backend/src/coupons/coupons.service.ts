import type { QueryFilter } from 'mongoose';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateCouponDto } from './dtos/create-coupon.dto';
import { UpdateCouponDto } from './dtos/update-coupon.dto';
import { InjectModel } from '@nestjs/mongoose';
import { Coupon, CouponDocument } from './entities/coupon.entity';
import { ClientSession, Model, isValidObjectId } from 'mongoose';
import { escapeRegex } from 'src/common/utils/regex.util';

@Injectable()
export class CouponsService {
  constructor(
    @InjectModel(Coupon.name) private couponModel: Model<CouponDocument>,
  ) {}

  async create(createCouponDto: CreateCouponDto) {
    const normalizedCode = createCouponDto.code.trim().toUpperCase();
    const exists = await this.couponModel.findOne({
      code: normalizedCode,
      isDeleted: false,
    });

    if (exists) {
      throw new BadRequestException(`Mã giảm giá ${normalizedCode} đã tồn tại`);
    }

    return this.couponModel.create({
      ...createCouponDto,
      code: normalizedCode,
    });
  }

  async findAll(page: number, limit: number, keyword: string) {
    const skip = (page - 1) * limit;
    const filter: QueryFilter<CouponDocument> = { isDeleted: false };

    if (keyword && keyword.trim() !== '') {
      filter.code = {
        $regex: escapeRegex(keyword.trim()),
        $options: 'i',
      };
    }

    const [data, total] = await Promise.all([
      this.couponModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .exec(),
      this.couponModel.countDocuments(filter),
    ]);

    return {
      data,
      total,
      page,
      lastPage: Math.ceil(total / limit),
    };
  }

  async findActiveCoupons() {
    const now = new Date();
    return this.couponModel
      .find({
        isDeleted: false,
        isActive: true,
        expiryDate: { $gte: now },
        $or: [
          { usageLimit: { $lte: 0 } },
          { $expr: { $lt: ['$usedCount', '$usageLimit'] } },
        ],
      })
      .sort({ expiryDate: 1 })
      .select('-usedCount -usersUsed')
      .exec();
  }

  async findOne(id: string) {
    if (!isValidObjectId(id)) throw new BadRequestException('ID không hợp lệ');
    const coupon = await this.couponModel.findById(id);
    if (!coupon) throw new NotFoundException('Không tìm thấy mã giảm giá');
    return coupon;
  }

  async update(id: string, updateCouponDto: UpdateCouponDto) {
    if (!isValidObjectId(id)) throw new BadRequestException('ID không hợp lệ');

    const oldData = await this.couponModel.findById(id).lean();
    if (!oldData) throw new NotFoundException('Không tìm thấy mã giảm giá');

    if (updateCouponDto.code) {
      updateCouponDto.code = updateCouponDto.code.trim().toUpperCase();
    }

    const newData = await this.couponModel.findByIdAndUpdate(
      id,
      updateCouponDto,
      { new: true },
    );

    return { oldData, newData };
  }

  async updateActive(id: string, isActive: boolean) {
    if (!isValidObjectId(id)) throw new BadRequestException('ID không hợp lệ');

    const oldData = await this.couponModel.findById(id).lean();
    if (!oldData) throw new NotFoundException('Không tìm thấy mã giảm giá');

    const newData = await this.couponModel.findByIdAndUpdate(
      id,
      { isActive },
      { new: true },
    );

    return { oldData, newData };
  }

  async remove(id: string) {
    if (!isValidObjectId(id)) throw new BadRequestException('ID không hợp lệ');
    const deleted = await this.couponModel.findByIdAndUpdate(id, {
      isActive: false,
      isDeleted: true,
    });
    if (!deleted) throw new NotFoundException('Không tìm thấy mã để xóa');
    return deleted;
  }

  async incrementUsage(code: string, session?: ClientSession) {
    const normalized = code.trim().toUpperCase();
    const filter = {
      code: normalized,
      isActive: true,
      isDeleted: false,
      $or: [
        { usageLimit: { $lte: 0 } },
        { $expr: { $lt: ['$usedCount', '$usageLimit'] } },
      ],
    };
    const result = await this.couponModel.updateOne(
      filter,
      { $inc: { usedCount: 1 } },
      session ? { session } : undefined,
    );
    if (result && typeof result.matchedCount === 'number' && result.matchedCount === 0) {
      throw new BadRequestException('Mã giảm giá đã hết lượt sử dụng');
    }
  }

  async decrementUsage(code: string, session?: ClientSession) {
    const normalized = code.trim().toUpperCase();
    if (typeof this.couponModel.updateOne !== 'function') return;
    await this.couponModel.updateOne(
      { code: normalized, usedCount: { $gt: 0 } },
      { $inc: { usedCount: -1 } },
      session ? { session } : undefined,
    );
  }

  async validateCoupon(
    code: string,
    orderSubTotal?: number,
    session?: ClientSession,
  ) {
    const normalized = code.trim().toUpperCase();
    const query = this.couponModel.findOne({
      code: normalized,
      isActive: true,
      isDeleted: false,
    });
    const coupon =
      session && typeof query?.session === 'function'
        ? await query.session(session)
        : await query;

    if (!coupon) {
      throw new BadRequestException(
        'Mã giảm giá không tồn tại hoặc đã bị khóa',
      );
    }

    if (coupon.expiryDate && new Date() > new Date(coupon.expiryDate)) {
      throw new BadRequestException('Mã giảm giá đã hết hạn');
    }

    if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
      throw new BadRequestException('Mã giảm giá đã hết lượt sử dụng');
    }

    if (
      orderSubTotal !== undefined &&
      (coupon.minOrderValue ?? 0) > 0 &&
      orderSubTotal < coupon.minOrderValue
    ) {
      throw new BadRequestException(
        `Đơn hàng cần tối thiểu ${coupon.minOrderValue}đ để dùng mã ${normalized}`,
      );
    }

    return coupon;
  }
}
