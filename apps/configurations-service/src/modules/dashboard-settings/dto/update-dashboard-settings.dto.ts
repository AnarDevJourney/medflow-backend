import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export const WIDGET_SIZES = ['s', 'm', 'l', 'xl', 'full'] as const;
export const DASHBOARD_PERIODS = ['7d', '30d', '90d', '365d'] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];
// widget ids look like "appointments.heatmap"
export const WIDGET_ID = /^[a-z][a-z0-9-]{0,29}(\.[a-z0-9-]{1,30})?$/;
const sent = (field: unknown) => field !== undefined && field !== null;

export class DashboardWidgetDto {
  @ApiProperty({ example: 'appointments.heatmap' })
  @Matches(WIDGET_ID, { message: 'id must look like module.widget' })
  id!: string;

  @ApiProperty({ enum: WIDGET_SIZES })
  @IsIn(WIDGET_SIZES)
  size!: WidgetSize;

  // the raw value: implicit conversion would turn "no" into true
  @ApiProperty()
  @Transform(
    ({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key],
  )
  @IsBoolean()
  hidden!: boolean;
}

// PATCH /configurations/dashboard — only the sent fields change; null sets
// a field back to the default
export class UpdateDashboardSettingsDto {
  @ApiPropertyOptional({ type: [DashboardWidgetDto], nullable: true })
  @ValidateIf((_, value) => sent(value))
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => DashboardWidgetDto)
  widgets?: DashboardWidgetDto[] | null;

  @ApiPropertyOptional({ enum: DASHBOARD_PERIODS, nullable: true })
  @ValidateIf((_, value) => sent(value))
  @IsIn(DASHBOARD_PERIODS)
  period?: DashboardPeriod | null;
}
