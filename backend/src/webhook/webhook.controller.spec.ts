import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { WebhookController } from './webhook.controller';
import { WebhookService } from './webhook.service';

describe('WebhookController', () => {
  let controller: WebhookController;
  const handleSepayWebhook = jest.fn();
  const originalKey = process.env.SEPAY_API_KEY;

  beforeEach(async () => {
    process.env.SEPAY_API_KEY = 'test-sepay-key';
    handleSepayWebhook.mockReset().mockResolvedValue({ success: true });
    const module: TestingModule = await Test.createTestingModule({
      controllers: [WebhookController],
      providers: [
        { provide: WebhookService, useValue: { handleSepayWebhook } },
      ],
    }).compile();

    controller = module.get<WebhookController>(WebhookController);
  });

  afterAll(() => {
    if (originalKey === undefined) {
      delete process.env.SEPAY_API_KEY;
    } else {
      process.env.SEPAY_API_KEY = originalKey;
    }
  });

  it('rejects requests with invalid SePay API key', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      controller.handleSepay({} as any, 'Apikey wrong-key'),
    ).rejects.toThrow(UnauthorizedException);
    expect(handleSepayWebhook).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('accepts valid Apikey header and delegates to WebhookService', async () => {
    const payload = { id: 101, transferType: 'in' } as any;
    const result = await controller.handleSepay(
      payload,
      'Apikey test-sepay-key',
    );
    expect(handleSepayWebhook).toHaveBeenCalledWith(payload);
    expect(result).toEqual({ success: true });
  });
});
