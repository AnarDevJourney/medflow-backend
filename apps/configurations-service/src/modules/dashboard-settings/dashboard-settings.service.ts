import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppException, ErrorCode } from '@medflow/common';
import type {
  DashboardPeriod,
  DashboardWidgetDto,
  UpdateDashboardSettingsDto,
} from './dto/update-dashboard-settings.dto';

export interface DashboardSettingsResponse {
  widgets: DashboardWidgetDto[] | null; // null = the default layout
  period: DashboardPeriod | null; // null = 30 days
  updatedAt: string | null;
}

const DEFAULTS: DashboardSettingsResponse = {
  widgets: null,
  period: null,
  updatedAt: null,
};

// Own dashboard layout. Which widgets exist and who may see them is the
// frontend's business (each widget's data endpoint checks its permission);
// unknown ids are kept so a newer frontend's layout survives an older one.
@Injectable()
export class DashboardSettingsService {
  constructor(private readonly dataSource: DataSource) {}

  async get(userId: string): Promise<DashboardSettingsResponse> {
    const [row] = await this.dataSource.query<
      {
        widgets: DashboardWidgetDto[] | null;
        period: DashboardPeriod | null;
        updated_at: Date;
      }[]
    >(
      `SELECT widgets, period, updated_at FROM dashboard_settings WHERE user_id = $1`,
      [userId],
    );
    return row
      ? {
          widgets: row.widgets,
          period: row.period,
          updatedAt: row.updated_at.toISOString(),
        }
      : DEFAULTS;
  }

  async update(
    userId: string,
    dto: UpdateDashboardSettingsDto,
  ): Promise<DashboardSettingsResponse> {
    const columns: string[] = [];
    const params: unknown[] = [userId];
    if (dto.widgets !== undefined) {
      if (dto.widgets) {
        const ids = dto.widgets.map((w) => w.id);
        if (new Set(ids).size !== ids.length) {
          throw new AppException(
            HttpStatus.BAD_REQUEST,
            ErrorCode.VALIDATION_ERROR,
            'A widget appears twice',
            [{ field: 'widgets', errors: ['widget ids must be unique'] }],
          );
        }
      }
      columns.push('widgets');
      // only the known keys, in a fixed shape; SQL NULL for the default
      params.push(
        dto.widgets
          ? JSON.stringify(
              dto.widgets.map(({ id, size, hidden }) => ({ id, size, hidden })),
            )
          : null,
      );
    }
    if (dto.period !== undefined) {
      columns.push('period');
      params.push(dto.period);
    }
    if (columns.length === 0) return this.get(userId);

    await this.dataSource.query(
      `INSERT INTO dashboard_settings (user_id, ${columns.join(', ')})
       VALUES ($1, ${columns.map((_, i) => `$${i + 2}`).join(', ')})
       ON CONFLICT (user_id) DO UPDATE SET
         ${columns.map((c) => `${c} = EXCLUDED.${c}`).join(', ')},
         updated_at = now()`,
      params,
    );
    return this.get(userId);
  }

  async reset(userId: string): Promise<void> {
    await this.dataSource.query(
      `DELETE FROM dashboard_settings WHERE user_id = $1`,
      [userId],
    );
  }
}
