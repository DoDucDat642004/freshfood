import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

class AddressDto {
  @IsNotEmpty({ message: 'Tỉnh/Thành phố không được để trống' })
  @IsString()
  city!: string;

  @IsNotEmpty({ message: 'Quận/Huyện không được để trống' })
  @IsString()
  district!: string;

  @IsNotEmpty({ message: 'Phường/Xã không được để trống' })
  @IsString()
  ward!: string;

  @IsNotEmpty({ message: 'Số nhà/Tên đường không được để trống' })
  @IsString()
  street!: string;
}

class CustomerInfoDto {
  @IsNotEmpty({ message: 'Tên người nhận không được để trống' })
  @IsString()
  name!: string;

  @IsNotEmpty({ message: 'Số điện thoại không được để trống' })
  @IsString()
  phone!: string;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => AddressDto)
  address!: AddressDto;

  @IsOptional()
  @IsString()
  note?: string;
}

class OrderItemDto {
  @IsNotEmpty({ message: 'ID sản phẩm là bắt buộc' })
  @IsString()
  productId!: string;

  @IsNumber()
  @Min(1, { message: 'Số lượng phải ít nhất là 1' })
  quantity!: number;
}

export class CreateOrderDto {
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CustomerInfoDto)
  customerInfo!: CustomerInfoDto;

  @IsArray({ message: 'Danh sách sản phẩm phải là một mảng' })
  @ArrayMinSize(1, { message: 'Đơn hàng phải có ít nhất 1 sản phẩm' })
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];

  @IsNotEmpty({ message: 'Phương thức thanh toán là bắt buộc' })
  @IsString()
  paymentMethod!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  couponCodes?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}
