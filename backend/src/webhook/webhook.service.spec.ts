import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { WebhookService } from './webhook.service';
import { Order } from 'src/orders/entities/order.entity';
import { PaymentTransaction } from './entities/payment-transaction.entity';

describe('WebhookService', () => {
  let service: WebhookService;
  const orderModel = { findById: jest.fn() };
  const transModel = { findOne: jest.fn(), create: jest.fn() };

  beforeEach(async () => {
    orderModel.findById.mockReset();
    transModel.findOne.mockReset();
    transModel.create.mockReset();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebhookService,
        { provide: getModelToken(Order.name), useValue: orderModel },
        {
          provide: getModelToken(PaymentTransaction.name),
          useValue: transModel,
        },
      ],
    }).compile();

    service = module.get<WebhookService>(WebhookService);
  });

  it('returns Already processed when transactionId already exists', async () => {
    transModel.findOne.mockResolvedValue({ transactionId: 42 });
    const result = await service.handleSepayWebhook({
      id: 42,
      transferType: 'in',
    } as any);
    expect(result).toEqual({ success: true, message: 'Already processed' });
    expect(transModel.create).not.toHaveBeenCalled();
  });

  it('logs transaction and skips order update for outgoing transfers', async () => {
    transModel.findOne.mockResolvedValue(null);
    transModel.create.mockResolvedValue({});
    const result = await service.handleSepayWebhook({
      id: 43,
      gateway: 'VCB',
      transactionDate: '2026-01-01',
      accountNumber: '123',
      content: 'OUT',
      transferAmount: 10000,
      transferType: 'out',
    } as any);
    expect(transModel.create).toHaveBeenCalledTimes(1);
    expect(orderModel.findById).not.toHaveBeenCalled();
    expect(result).toBeUndefined();
  });
});
