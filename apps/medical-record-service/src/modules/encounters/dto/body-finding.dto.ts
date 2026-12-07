import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  BODY_REGION_CODES,
  BodySide,
  BodySurface,
  FindingSeverity,
  FindingType,
} from '../body-map/body-regions';
import type { BodyRegion } from '../body-map/body-regions';

const trimToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;
// the value as sent: implicit conversion would accept "5"
const raw = ({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
  obj[key];

// Where on the 3D model (model units, the body is about 2 tall)
export class BodyPointDto {
  @Transform(raw)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-10)
  @Max(10)
  x: number;

  @Transform(raw)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-10)
  @Max(10)
  y: number;

  @Transform(raw)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-10)
  @Max(10)
  z: number;
}

// PATCH /encounters/:id/body-findings/:findingId — what it is, how bad,
// the note. The place is not edited: moving a mark = remove + add.
export class UpdateBodyFindingDto {
  @ApiPropertyOptional({ enum: FindingType })
  @IsOptional()
  @IsEnum(FindingType)
  findingType?: FindingType;

  @ApiPropertyOptional({ enum: FindingSeverity })
  @IsOptional()
  @IsEnum(FindingSeverity)
  severity?: FindingSeverity;

  // 0–10, only for PAIN; null clears it
  @ApiPropertyOptional({ nullable: true, minimum: 0, maximum: 10 })
  @IsOptional()
  @Transform(raw)
  @IsInt()
  @Min(0)
  @Max(10)
  painScore?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}

// POST /encounters/:id/body-findings (no inheritance: the update DTO's
// IsOptional would leave type and severity optional here too)
export class CreateBodyFindingDto {
  @ApiProperty({ enum: BODY_REGION_CODES })
  @IsIn(BODY_REGION_CODES)
  region: BodyRegion;

  @ApiProperty({ enum: BodySide })
  @IsEnum(BodySide)
  side: BodySide;

  @ApiProperty({ enum: BodySurface })
  @IsEnum(BodySurface)
  surface: BodySurface;

  @ApiProperty({ enum: FindingType })
  @IsEnum(FindingType)
  findingType: FindingType;

  @ApiProperty({ enum: FindingSeverity })
  @IsEnum(FindingSeverity)
  severity: FindingSeverity;

  // 0–10, only for PAIN
  @ApiPropertyOptional({ nullable: true, minimum: 0, maximum: 10 })
  @IsOptional()
  @Transform(raw)
  @IsInt()
  @Min(0)
  @Max(10)
  painScore?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  note?: string | null;

  @ApiPropertyOptional({ type: BodyPointDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => BodyPointDto)
  point?: BodyPointDto | null;
}
