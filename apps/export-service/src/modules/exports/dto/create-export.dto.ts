import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  EXPORT_MAX_IDS,
  EXPORT_SCOPES,
  PaginationQueryDto,
  type ExportScope,
} from '@medflow/common';
import {
  EXPORT_RESOURCE_KEYS,
  type ExportResourceKey,
} from '../export-resources';
import { EXPORT_FORMATS, type ExportFormat } from '../writers/file-writers';
import { EXPORT_LOCALES, type ExportLocale } from '../writers/format';

// Ints in a JSON body stay what was sent ("5" is not 5)
const raw = ({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
  obj[key];

export class ExportColumnDto {
  // The table's column key (same rule as table settings)
  @ApiProperty({ example: 'name' })
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}$/)
  key: string;

  // The column title on the user's screen (already translated)
  @ApiProperty({ example: 'Pasiyent' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  header: string;

  // Translated enum values, e.g. { "ACTIVE": "Aktiv" } — checked in the service
  @ApiPropertyOptional({ example: { MALE: 'Kişi', FEMALE: 'Qadın' } })
  @IsOptional()
  @IsObject()
  labels?: Record<string, string>;
}

// POST /exports
export class CreateExportDto {
  @ApiProperty({ enum: EXPORT_RESOURCE_KEYS })
  @IsIn(EXPORT_RESOURCE_KEYS)
  resource: ExportResourceKey;

  @ApiProperty({ enum: EXPORT_FORMATS })
  @IsIn(EXPORT_FORMATS)
  format: ExportFormat;

  // Column headers come translated; this decides dates, numbers, yes/no
  // and the CSV separator
  @ApiProperty({ enum: EXPORT_LOCALES })
  @IsIn(EXPORT_LOCALES)
  locale: ExportLocale;

  @ApiProperty({ enum: EXPORT_SCOPES })
  @IsIn(EXPORT_SCOPES)
  scope: ExportScope;

  // The list endpoint's parameters exactly as the table sends them
  @ApiProperty({
    example: { search: 'leyla', isActive: true, sort: 'name:asc' },
  })
  @IsObject()
  query: Record<string, unknown>;

  @ApiPropertyOptional({ type: [String] })
  @ValidateIf((o: CreateExportDto) => o.scope === 'selected')
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(EXPORT_MAX_IDS)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  ids?: string[];

  @ApiPropertyOptional()
  @ValidateIf((o: CreateExportDto) => o.scope === 'page')
  @Transform(raw)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional()
  @ValidateIf((o: CreateExportDto) => o.scope === 'page')
  @Transform(raw)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  // In the user's order = the file's column order
  @ApiProperty({ type: [ExportColumnDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(80)
  @ValidateNested({ each: true })
  @Type(() => ExportColumnDto)
  columns: ExportColumnDto[];

  // Worksheet name (the table's title in the user's language)
  @ApiPropertyOptional({ example: 'Pasiyentlər' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  sheetName?: string;
}

// GET /exports?page=1&limit=20
export class ListExportsQueryDto extends PaginationQueryDto {}
