import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '@medflow/common';
import { FileCategory, FileOwnerType } from '../entities/file.entity';
import { MIME_EXTENSIONS } from '../file-rules';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Step 1 of an upload: the metadata. The answer is the PENDING file and a
// presigned POST the browser sends the bytes to (straight to MinIO).
export class CreateUploadDto {
  @ApiProperty({ enum: FileCategory })
  @IsEnum(FileCategory)
  category: FileCategory;

  // patientId (PATIENT_DOCUMENT), labOrderId (LAB_RESULT), userId (AVATAR)
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  ownerId: string;

  @ApiProperty({ example: 'referral.pdf' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(500) // cleaned and cut to 255 by the service
  fileName: string;

  @ApiProperty({ enum: Object.keys(MIME_EXTENSIONS) })
  @IsIn(Object.keys(MIME_EXTENSIONS), {
    message:
      'mimeType must be PDF, JPEG, PNG, WEBP, HEIC, HEIF, TIFF, DOCX or XLSX',
  })
  mimeType: string;

  // Exact size in bytes; the presigned POST accepts only this size.
  // Kept raw: "5" must not become 5 by implicit conversion.
  @ApiProperty({ example: 182044 })
  @Transform(
    ({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key],
  )
  @IsInt()
  @Min(1)
  @Max(100 * 1024 * 1024) // the category's own limit is checked by the service
  sizeBytes: number;

  @ApiPropertyOptional({ example: 'Referral letter from clinic X' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  description?: string;
}

// GET /files — by owner (ownerType + ownerId) or every file of a patient
// (patientId: documents + lab result files)
export class FileQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: FileOwnerType })
  @ValidateIf(
    (o: FileQueryDto) => o.ownerId !== undefined || o.ownerType !== undefined,
  )
  @IsEnum(FileOwnerType)
  ownerType?: FileOwnerType;

  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf(
    (o: FileQueryDto) => o.ownerType !== undefined || o.ownerId !== undefined,
  )
  @IsUUID()
  ownerId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @ApiPropertyOptional({ enum: FileCategory })
  @IsOptional()
  @IsEnum(FileCategory)
  category?: FileCategory;

  @ApiPropertyOptional({ maxLength: 100, description: 'Name or description' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class DownloadQueryDto {
  // inline = preview in the browser, attachment = save as
  @ApiPropertyOptional({
    enum: ['inline', 'attachment'],
    default: 'attachment',
  })
  @IsOptional()
  @IsIn(['inline', 'attachment'])
  disposition?: 'inline' | 'attachment';
}

export class UpdateFileDto {
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  description?: string | null;
}

export class InternalFileQueryDto {
  @ApiProperty({ enum: FileOwnerType })
  @IsEnum(FileOwnerType)
  ownerType: FileOwnerType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  ownerId: string;
}
