import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PaymentMethod } from '../entities/payment.entity';

const trimToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;
// the value as sent: implicit conversion would accept "5" for money
const raw = ({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
  obj[key];

// One method's share of a payment
export class PaymentPartDto {
  @ApiProperty({ example: 30 })
  @Transform(raw)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(9999999.99)
  amount: number;

  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  method: PaymentMethod;

  @ApiPropertyOptional({ nullable: true, example: 'POS 004512' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  reference?: string | null;
}

// POST /invoices/:id/payments — at most what is still owed. Either one
// method ({ amount, method, reference? }) or a split payment
// ({ parts: [...] }, e.g. part card, part cash: each method once).
export class CreatePaymentDto {
  @ApiPropertyOptional({ example: 50 })
  @ValidateIf((o: CreatePaymentDto) => o.parts === undefined)
  @Transform(raw)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(9999999.99)
  amount?: number;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @ValidateIf((o: CreatePaymentDto) => o.parts === undefined)
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;

  @ApiPropertyOptional({ nullable: true, example: 'POS 004512' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  reference?: string | null;

  @ApiPropertyOptional({ type: [PaymentPartDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ArrayUnique((p: PaymentPartDto) => p?.method, {
    message: 'each method may appear only once',
  })
  @ValidateNested({ each: true })
  @Type(() => PaymentPartDto)
  parts?: PaymentPartDto[];
}
