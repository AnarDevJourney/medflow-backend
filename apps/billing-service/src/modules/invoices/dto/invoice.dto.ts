import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '@medflow/common';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
// the value as sent: implicit conversion would accept "5" for money
const raw = ({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
  obj[key];
const MONEY = { allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 };

// UNPAID = issued or partly paid (the "to collect" tab)
export const INVOICE_FILTERS = [
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'CANCELLED',
  'UNPAID',
  'OVERDUE',
] as const;
export const INVOICE_SORTS = [
  'createdAt:desc',
  'createdAt:asc',
  'total:desc',
  'total:asc',
  'dueDate:asc',
  'dueDate:desc',
] as const;

// GET /invoices
export class InvoiceQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: INVOICE_FILTERS })
  @IsOptional()
  @IsIn(INVOICE_FILTERS)
  status?: (typeof INVOICE_FILTERS)[number];

  @ApiPropertyOptional({ description: 'Number, patient name or MRN' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @ApiPropertyOptional({ description: 'Created from (ISO)' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ description: 'Created up to (ISO)' })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;

  @ApiPropertyOptional({ enum: INVOICE_SORTS, default: 'createdAt:desc' })
  @IsOptional()
  @IsIn(INVOICE_SORTS)
  declare sort?: (typeof INVOICE_SORTS)[number];
}

// POST /invoices/:id/items — a service from the price list on a draft
export class AddItemDto {
  @ApiProperty({ example: 'ECG' })
  @Transform(upper)
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  serviceCode: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 99, default: 1 })
  @IsOptional()
  @Transform(raw)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity?: number;
}

// PATCH /invoices/:id/items/:itemId
export class UpdateItemDto {
  @ApiProperty({ minimum: 1, maximum: 99 })
  @Transform(raw)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity: number;
}

// PATCH /invoices/:id/discount — an amount (the UI may work in percent)
export class DiscountDto {
  @ApiProperty({ example: 10 })
  @Transform(raw)
  @IsNumber(MONEY)
  @Min(0)
  @Max(9999999.99)
  discountAmount: number;
}

// PATCH /invoices/:id/cancel
export class CancelInvoiceDto {
  @ApiProperty({ example: 'Visit billed twice by mistake' })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
