import {
  BadRequestException,
  Controller,
  Post,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  ParseFilePipe,
  MaxFileSizeValidator,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import * as fs from 'fs';
import { randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { AuthenticationGuard } from 'src/guards/authentication.guard';

const ALLOWED_IMAGE_MIMES = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);

const FORBIDDEN_EXTENSIONS = new Set([
  '.svg',
  '.svgz',
  '.html',
  '.htm',
  '.xhtml',
  '.js',
  '.mjs',
  '.cjs',
  '.php',
  '.sh',
  '.exe',
]);

function isAllowedImageMetadata(
  originalname: string | undefined,
  mimetype: string | undefined,
): boolean {
  const rawExt = extname(originalname || '').toLowerCase();
  return (
    !FORBIDDEN_EXTENSIONS.has(rawExt) &&
    Boolean(mimetype && ALLOWED_IMAGE_MIMES.has(mimetype))
  );
}

function hasValidRasterMagicBytes(header: Buffer, mime: string): boolean {
  if (header.length < 12) return false;
  if (mime === 'image/jpeg') {
    return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47
    );
  }
  if (mime === 'image/gif') {
    const sig = header.subarray(0, 6).toString('ascii');
    return sig === 'GIF87a' || sig === 'GIF89a';
  }
  if (mime === 'image/webp') {
    return (
      header.subarray(0, 4).toString('ascii') === 'RIFF' &&
      header.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

@Controller('upload')
@UseGuards(AuthenticationGuard)
export class UploadController {
  constructor(private readonly configService: ConfigService) {}

  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      fileFilter: (_req, file, callback) => {
        if (!isAllowedImageMetadata(file.originalname, file.mimetype)) {
          return callback(
            new BadRequestException(
              'Chỉ chấp nhận file ảnh định dạng JPG, PNG, WEBP hoặc GIF',
            ),
            false,
          );
        }
        callback(null, true);
      },
      storage: diskStorage({
        destination: './uploads',
        filename: (_req, file, callback) => {
          const canonicalExt =
            ALLOWED_IMAGE_MIMES.get(file.mimetype) || '.img';
          callback(null, `${Date.now()}-${randomUUID()}${canonicalExt}`);
        },
      }),
    }),
  )
  uploadFile(
    @UploadedFile(
      new ParseFilePipe({
        validators: [new MaxFileSizeValidator({ maxSize: 1024 * 1024 * 5 })],
      }),
    )
    file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('Không tìm thấy file tải lên');
    }

    if (!isAllowedImageMetadata(file.originalname, file.mimetype)) {
      if (file.path && fs.existsSync(file.path)) {
        fs.unlinkSync(file.path);
      }
      throw new BadRequestException(
        'Chỉ chấp nhận file ảnh định dạng JPG, PNG, WEBP hoặc GIF',
      );
    }

    if (file.path && fs.existsSync(file.path)) {
      const fd = fs.openSync(file.path, 'r');
      const header = Buffer.alloc(12);
      try {
        fs.readSync(fd, header, 0, 12, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (!hasValidRasterMagicBytes(header, file.mimetype)) {
        fs.unlinkSync(file.path);
        throw new BadRequestException(
          'Nội dung file không khớp với định dạng ảnh hợp lệ',
        );
      }
    }

    const baseUrl = (
      this.configService.get<string>('BACKEND_URL') || ''
    ).replace(/\/+$/, '');
    return {
      url: `${baseUrl}/uploads/${file.filename}`,
    };
  }
}
