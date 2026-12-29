import {
  Body,
  Controller,
  Headers,
  Logger,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { WebhookService } from './webhook.service';
import { WebhookDto } from './dtos/create-webhook.dto';

@Controller('webhook')
export class WebhookController {
  private readonly logger = new Logger(WebhookController.name);

  constructor(private readonly webhookService: WebhookService) {}

  @Post('sepay')
  async handleSepay(
    @Body() payload: WebhookDto,
    @Headers('authorization') authHeader: string,
  ) {
    const expectedKey = process.env.SEPAY_API_KEY?.trim();
    if (!expectedKey) {
      this.logger.error('SEPAY_API_KEY is not configured');
      throw new UnauthorizedException('Cấu hình SePay API Key chưa sẵn sàng');
    }

    const trimmedHeader = authHeader?.trim() || '';
    const parts = trimmedHeader.split(/\s+/);
    const token =
      parts.length > 1 ? parts[parts.length - 1] : trimmedHeader;

    const expectedBuf = Buffer.from(expectedKey, 'utf8');
    const actualBuf = Buffer.from(token, 'utf8');

    if (
      !token ||
      expectedBuf.length !== actualBuf.length ||
      !timingSafeEqual(expectedBuf, actualBuf)
    ) {
      this.logger.warn('Rejected SePay webhook with invalid API key');
      throw new UnauthorizedException('Sai SePay API Key');
    }

    await this.webhookService.handleSepayWebhook(payload);
    return { success: true };
  }
}
