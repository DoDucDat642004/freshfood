import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { MailService } from './mail.service';
import { MAIL_TRANSPORTER } from './mail.module';

describe('MailService', () => {
  let service: MailService;
  const sendMail = jest.fn();
  const configGet = jest.fn((key: string) => {
    const values: Record<string, string> = {
      MAIL_USER: 'support@freshfood.example',
      FRONTEND_URL: 'https://freshfood.example',
    };
    return values[key];
  });

  beforeEach(async () => {
    sendMail.mockReset().mockResolvedValue({ messageId: 'msg-1' });
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MailService,
        { provide: MAIL_TRANSPORTER, useValue: { sendMail } },
        { provide: ConfigService, useValue: { get: configGet } },
      ],
    }).compile();

    service = module.get<MailService>(MailService);
  });

  it('sends password reset email with token and frontend reset link', async () => {
    await service.sendPasswordResetEmail('user@example.com', 'TOKEN123');

    expect(sendMail).toHaveBeenCalledTimes(1);
    const payload = sendMail.mock.calls[0][0];
    expect(payload.from).toBe('"FreshFood Support" <support@freshfood.example>');
    expect(payload.to).toBe('user@example.com');
    expect(payload.subject).toContain('FreshFood');
    expect(payload.html).toContain('TOKEN123');
    expect(payload.html).toContain(
      'https://freshfood.example/reset-password?token=TOKEN123',
    );
  });

  it('sends contact reply email with customer name, question, and reply', async () => {
    await service.sendContactReply(
      'customer@example.com',
      'Minh',
      'Order status?',
      'Your order is being packed.',
    );

    expect(sendMail).toHaveBeenCalledTimes(1);
    const payload = sendMail.mock.calls[0][0];
    expect(payload.from).toBe('"FreshFood Support" <support@freshfood.example>');
    expect(payload.to).toBe('customer@example.com');
    expect(payload.html).toContain('Minh');
    expect(payload.html).toContain('Order status?');
    expect(payload.html).toContain('Your order is being packed.');
  });
});
