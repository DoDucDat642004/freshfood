import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { UpdateProfileDto } from './update-profile.dto';

export class CreateStaffDto {
  @IsNotEmpty({ message: 'Họ tên không được để trống' })
  @IsString()
  name!: string;

  @IsEmail({}, { message: 'Email không hợp lệ' })
  email!: string;

  @IsString()
  @MinLength(6, { message: 'Mật khẩu tối thiểu 6 ký tự' })
  password!: string;

  @IsNotEmpty({ message: 'Vai trò là bắt buộc' })
  @IsString()
  roleId!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  department?: string;

  @IsOptional()
  @IsString()
  employeeCode?: string;

  @IsOptional()
  @IsString()
  avatar?: string;
}

export class AdminUpdateUserDto extends UpdateProfileDto {
  @IsOptional()
  @IsString()
  department?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
