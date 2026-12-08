import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsDefined,
  IsObject,
  IsOptional,
  Matches,
  ValidateNested,
} from 'class-validator';
import { SLUG as TABLE_KEY, UpdateTableSettingsDto } from 'tablesync-nest';
import { UpdateDashboardSettingsDto } from '../../dashboard-settings/dto/update-dashboard-settings.dto';
import { UpdateSidebarSettingsDto } from '../../sidebar-settings/dto/update-sidebar-settings.dto';
import { UpdateThemeSettingsDto } from '../../theme-settings/dto/update-theme-settings.dto';

// The file a user downloads on one account and uploads on another
export const PROFILE_FORMAT = 'medflow-profile';
export const PROFILE_VERSION = 1;
// same limit as tablesync's maxTablesPerUser default
export const MAX_PROFILE_TABLES = 200;

export class ProfileTableDto extends UpdateTableSettingsDto {
  @ApiProperty({ example: 'patients' })
  @Matches(TABLE_KEY, {
    message: 'tableKey must be a lowercase slug (a-z, 0-9, -)',
  })
  tableKey!: string;
}

// Each section is optional: only the sent ones are applied, and a sent one
// replaces that part of the user's settings completely (missing fields =
// default). The same DTOs as the PATCH endpoints, so the same rules.
export class ProfileSectionsDto {
  @ApiPropertyOptional({ type: UpdateThemeSettingsDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => UpdateThemeSettingsDto)
  theme?: UpdateThemeSettingsDto;

  @ApiPropertyOptional({ type: UpdateSidebarSettingsDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => UpdateSidebarSettingsDto)
  sidebar?: UpdateSidebarSettingsDto;

  @ApiPropertyOptional({ type: UpdateDashboardSettingsDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => UpdateDashboardSettingsDto)
  dashboard?: UpdateDashboardSettingsDto;

  @ApiPropertyOptional({ type: [ProfileTableDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PROFILE_TABLES)
  @ValidateNested({ each: true })
  @Type(() => ProfileTableDto)
  tables?: ProfileTableDto[];
}

// POST /configurations/profile/import
export class ImportProfileDto {
  @ApiProperty({ example: PROFILE_FORMAT })
  @Equals(PROFILE_FORMAT, { message: 'this is not a MedFlow profile file' })
  format!: string;

  @ApiProperty({ example: PROFILE_VERSION })
  @Equals(PROFILE_VERSION, {
    message: `unsupported profile version (expected ${PROFILE_VERSION})`,
  })
  version!: number;

  @ApiProperty({ type: ProfileSectionsDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ProfileSectionsDto)
  sections!: ProfileSectionsDto;
}
