import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { LabPriority } from '../entities/lab-order.entity';

const trimToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;
const upperAll = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? (value as unknown[]).map((v) =>
        typeof v === 'string' ? v.trim().toUpperCase() : v,
      )
    : value;
const rawBoolean = ({
  obj,
  key,
}: {
  obj: Record<string, unknown>;
  key: string;
}) => obj[key];

// POST /encounters/:id/lab-orders — one order per test, same priority and
// notes (DOC 6.5 takes one testCode; several at once is our addition)
export class CreateLabOrdersDto {
  @ApiProperty({ example: ['CBC', 'CRP'] })
  @Transform(upperAll)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(20, { each: true })
  testCodes: string[];

  @ApiPropertyOptional({ enum: LabPriority, default: LabPriority.ROUTINE })
  @IsOptional()
  @IsEnum(LabPriority)
  priority?: LabPriority;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Why the doctor ordered it',
  })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(1000)
  clinicalNotes?: string | null;
}

export class LabValueDto {
  @ApiProperty({ example: 'HGB' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  parameterCode: string;

  @ApiProperty({ example: 13.2 })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(999999)
  value: number;
}

// PATCH /lab-orders/:id/result. A test with parameters needs every value;
// a text-only test (urinalysis) needs the summary. isAbnormal defaults to
// "a value is outside its range".
export class LabResultDto {
  @ApiPropertyOptional({ type: [LabValueDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => LabValueDto)
  values?: LabValueDto[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(2000)
  resultSummary?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(rawBoolean)
  @IsBoolean()
  isAbnormal?: boolean;

  // The analyser report (PDF / image) uploaded to file-service for this order
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  resultFileId?: string;
}

// PATCH /lab-orders/:id/result-file — attach / replace / remove the report
// of a completed order (the analyser PDF often comes later)
export class LabResultFileDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  resultFileId: string | null;
}

// GET /lab-orders/queue
export class LabQueueQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Without it: every department',
  })
  @IsOptional()
  @IsUUID()
  departmentId?: string;
}
