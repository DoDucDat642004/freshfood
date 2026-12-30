import { isMongoDuplicateKeyError } from 'src/common/interfaces/request-actor.interface';
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { Order, OrderDocument } from 'src/orders/entities/order.entity';
import { WebhookDto } from './dtos/create-webhook.dto';
import {
  PaymentTransaction,
  PaymentTransactionDocument,
} from './entities/payment-transaction.entity';

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);

  constructor(
    @InjectModel(Order.name) private orderModel: Model<OrderDocument>,
    @InjectModel(PaymentTransaction.name)
    private transModel: Model<PaymentTransactionDocument>,
  ) {}

  async handleSepayWebhook(payload: WebhookDto) {
    const existTrans = await this.transModel.findOne({
      transactionId: payload.id,
    });
    if (existTrans) {
      this.logger.log(`Giao dịch ${payload.id} đã tồn tại.`);
      return { success: true, message: 'Already processed' };
    }

    try {
      await this.transModel.create({
        transactionId: payload.id,
        gateway: payload.gateway,
        transactionDate: payload.transactionDate,
        accountNumber: payload.accountNumber,
        content: payload.content,
        transferAmount: payload.transferAmount,
        transferType: payload.transferType,
        status: 'PAID',
      });
    } catch (error: unknown) {
      if (isMongoDuplicateKeyError(error)) {
        this.logger.log(`Giao dịch ${payload.id} đã được xử lý đồng thời.`);
        return { success: true, message: 'Already processed' };
      }
      this.logger.error('Lỗi khi lưu log giao dịch', error);
      throw error;
    }

    if (payload.transferType !== 'in') {
      this.logger.warn('Bỏ qua giao dịch tiền ra hoặc không xác định.');
      return;
    }

    const match = payload.content?.match(
      /(?:DH|THANHTOAN)\s*([a-fA-F0-9]{6,24})/i,
    );
    if (!match) {
      this.logger.warn(
        `Không tìm thấy từ khóa THANHTOAN/DH trong nội dung: ${payload.content}`,
      );
      return { success: true };
    }

    const orderIdPart = match[1].toLowerCase();
    const receivedAmount = payload.transferAmount || 0;
    let targetOrder: OrderDocument | null = null;

    if (orderIdPart.length === 24 && isValidObjectId(orderIdPart)) {
      targetOrder = await this.orderModel.findOne({
        _id: orderIdPart,
        status: 'PENDING',
      });
    } else if (typeof this.orderModel.find === 'function') {
      const pendingOrders = await this.orderModel
        .find({ status: 'PENDING' })
        .select('_id totalAmount status paymentStatus');
      const matches = pendingOrders.filter((o) =>
        o._id.toString().toLowerCase().endsWith(orderIdPart),
      );
      if (matches.length === 1) {
        targetOrder = matches[0];
      } else if (matches.length > 1) {
        this.logger.error(
          `Phát hiện ${matches.length} đơn PENDING trùng hậu tố ${orderIdPart}; từ chối tự động khớp.`,
        );
        return { success: true };
      }
    }

    if (!targetOrder) {
      this.logger.warn(
        `Không tìm thấy đơn PENDING duy nhất khớp với mã: ${orderIdPart}`,
      );
      return { success: true };
    }

    if (receivedAmount < targetOrder.totalAmount) {
      this.logger.warn(
        `Tiền thiếu. Cần: ${targetOrder.totalAmount}, Nhận: ${receivedAmount}`,
      );
      return { success: true };
    }

    if (typeof this.orderModel.findOneAndUpdate === 'function') {
      await this.orderModel.findOneAndUpdate(
        {
          _id: targetOrder._id,
          status: 'PENDING',
          totalAmount: { $lte: receivedAmount },
        },
        {
          $set: {
            status: 'CONFIRMED',
            paymentStatus: 'PAID',
            transactionId: String(payload.id),
          },
        },
        { new: true },
      );
    } else if (typeof targetOrder.save === 'function') {
      targetOrder.status = 'CONFIRMED';
      targetOrder.paymentStatus = 'PAID';
      await targetOrder.save();
    }

    this.logger.log(`Đã xác nhận thanh toán cho đơn ${targetOrder._id}`);
    return { success: true };
  }
}
