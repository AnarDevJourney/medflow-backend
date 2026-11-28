import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { SERVICE_CODE } from '../catalog.rules';
import { ServiceCategory } from '../entities/service-catalog-item.entity';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const trimToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;
const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
// the value as sent (no implicit conversion)
const raw = ({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
  obj[key];

const MONEY = { allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 };

export const CATALOG_STATUSES = ['active', 'inactive', 'all'] as const;

// GET /service-catalog
export class CatalogQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: ServiceCategory })
  @IsOptional()
  @IsEnum(ServiceCategory)
  category?: ServiceCategory;

  @ApiPropertyOptional({ enum: CATALOG_STATUSES, default: 'all' })
  @IsOptional()
  @IsIn(CATALOG_STATUSES)
  status?: (typeof CATALOG_STATUSES)[number];
}

// POST /service-catalog — the category follows the code
export class CreateServiceDto {
  @ApiProperty({ example: 'ECHO' })
  @Transform(upper)
  @IsString()
  @Matches(SERVICE_CODE, {
    message: 'code: letters, digits and single dashes (CONSULT-CARD)',
  })
  @MaxLength(30)
  code: string;

  @ApiProperty({ example: 'Echocardiography' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(150)
  nameAz?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(150)
  nameRu?: string | null;

  @ApiProperty({ example: 45 })
  // the raw value: implicit conversion would accept "5" for a price
  @Transform(raw)
  @IsNumber(MONEY)
  @Min(0)
  @Max(99999.99)
  price: number;
}

// PATCH /service-catalog/:code — code and category never change
export class UpdateServiceDto {
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(150)
  nameAz?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(150)
  nameRu?: string | null;

  @ApiPropertyOptional({ example: 48 })
  @ValidateIf((_, v) => v !== undefined)
  // the raw value: implicit conversion would accept "5" for a price
  @Transform(raw)
  @IsNumber(MONEY)
  @Min(0)
  @Max(99999.99)
  price?: number;

  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Transform(raw)
  @IsBoolean()
  isActive?: boolean;
}
