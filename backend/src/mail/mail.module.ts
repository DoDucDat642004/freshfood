import { Module, Global } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { MailService } from './mail.service';

export const MAIL_TRANSPORTER = 'MAIL_TRANSPORTER';

@Global()
@Module({
  providers: [
    {
      provide: MAIL_TRANSPORTER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const port = Number(config.get('MAIL_PORT') ?? 587);
        const secure =
          config.get('MAIL_SECURE') === 'true' ||
          config.get('MAIL_SECURE') === true ||
          port === 465;
        return nodemailer.createTransport({
          host: config.get('MAIL_HOST') || 'smtp.gmail.com',
          port,
          secure,
          auth: {
            user: config.get('MAIL_USER'),
            pass: config.get('MAIL_PASS'),
          },
        });
      },
    },
    MailService,
  ],
  exports: [MailService, MAIL_TRANSPORTER],
})
export class MailModule {}
