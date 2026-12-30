import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { OrderStatus } from '../enums/order_status.enum';
import { PaymentStatus } from '../enums/payment_status.enum';

export type OrderDocument = Order & Document;

@Schema({ _id: false })
export class OrderItem {
  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId!: Types.ObjectId;

  @Prop({ required: true })
  sku!: string;

  @Prop({ required: true })
  productName!: string;

  @Prop({ required: true })
  productImage!: string;

  @Prop({ required: true, min: 1 })
  quantity!: number;

  @Prop({ required: true })
  price!: number;

  @Prop({ required: true })
  originalPrice!: number;
}

@Schema({ _id: false })
export class OrderHistory {
  @Prop({ required: true })
  status!: string;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  updatedBy?: Types.ObjectId | string;

  @Prop({ default: Date.now })
  timestamp!: Date;

  @Prop()
  note?: string;
}

@Schema({ timestamps: true })
export class Order {
  @Prop({ type: Types.ObjectId, ref: 'User', index: true })
  userId?: Types.ObjectId | string;

  @Prop()
  idempotencyKey?: string;

  @Prop({ type: Object, required: true })
  customerInfo!: {
    name: string;
    phone: string;
    address: {
      city: string;
      district: string;
      ward: string;
      street: string;
    };
    note?: string;
  };

  @Prop({ type: [OrderItem], required: true })
  items!: OrderItem[];

  @Prop({
    required: true,
    type: String,
    enum: OrderStatus,
    default: OrderStatus.PENDING,
  })
  status!: string;

  @Prop({ type: [OrderHistory], default: [] })
  history!: OrderHistory[];

  @Prop()
  cancelReason?: string;

  @Prop({ required: true, default: 'COD' })
  paymentMethod!: string;

  @Prop({ type: String, enum: PaymentStatus, default: PaymentStatus.UNPAID })
  paymentStatus!: string;

  @Prop()
  transactionId?: string;

  @Prop()
  shippingMethod?: string;

  @Prop()
  trackingCode?: string;

  @Prop({ default: 0 })
  subTotal!: number;

  @Prop({ default: 0 })
  shippingFee!: number;

  @Prop({ default: 0 })
  discountAmount!: number;

  @Prop({ required: true })
  totalAmount!: number;

  @Prop({
    type: [
      {
        code: String,
        discountValue: Number,
        couponId: { type: Types.ObjectId, ref: 'Coupon' },
      },
    ],
    default: [],
  })
  coupons!: { code: string; discountValue: number; couponId?: Types.ObjectId }[];
}

export const OrderSchema = SchemaFactory.createForClass(Order);

OrderSchema.index({ createdAt: -1 });
OrderSchema.index({ 'customerInfo.phone': 1 });
OrderSchema.index({ status: 1 });
OrderSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);
