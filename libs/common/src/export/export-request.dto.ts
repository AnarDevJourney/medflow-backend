import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Role } from '../enums/role.enum';
import {
  EXPORT_LOCALES,
  EXPORT_MAX_IDS,
  EXPORT_SCOPES,
  type ExportLocaleCode,
  type ExportScope,
} from './export-contract';

// The user the export runs for. Lists with "own" rules (a doctor's own
// appointments by default) apply them exactly as on screen.
export class ExportActorDto {
  @IsUUID()
  id: string;

  @IsEnum(Role)
  role: Role;

  @IsString()
  @MaxLength(200)
  name: string;

  @IsArray()
  @IsString({ each: true })
  permissions: string[];
}

// Body of POST /internal/exports/<resource>/count|rows (export-service only)
export class InternalExportRequestDto {
  // The list endpoint's query parameters, as the table sends them
  // (search, filters, sort). Validated with that endpoint's own DTO.
  @IsObject()
  query: Record<string, unknown>;

  @IsIn(EXPORT_SCOPES)
  scope: ExportScope;

  // scope 'selected': row ids (or codes, for tables keyed by a code)
  @ValidateIf((o: InternalExportRequestDto) => o.scope === 'selected')
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(EXPORT_MAX_IDS)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  ids?: string[];

  // scope 'page': the page on screen
  @ValidateIf((o: InternalExportRequestDto) => o.scope === 'page')
  @IsInt()
  @Min(1)
  page?: number;

  @ValidateIf((o: InternalExportRequestDto) => o.scope === 'page')
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  // Hard cap on rows sent (export-service's limit) — a safety net in case
  // rows were added between the count and the export
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxRows: number;

  @ValidateNested()
  @Type(() => ExportActorDto)
  actor: ExportActorDto;

  // The user's language, for values a table shows translated by the
  // server (e.g. a service's name_az / name_ru)
  @IsIn(EXPORT_LOCALES)
  locale: ExportLocaleCode;
}
