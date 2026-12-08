import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { TableColumnSetting } from 'tablesync-nest';
import { AppException, ErrorCode } from '@medflow/common';
import type { FieldError } from '@medflow/common';
import { assertValidGroups } from '../sidebar-settings/sidebar-settings.service';
import {
  ImportProfileDto,
  PROFILE_FORMAT,
  PROFILE_VERSION,
  ProfileSectionsDto,
  ProfileTableDto,
} from './dto/import-profile.dto';

export type ProfileSection = keyof ProfileSectionsDto;

export interface ProfileExport {
  format: typeof PROFILE_FORMAT;
  version: typeof PROFILE_VERSION;
  exportedAt: string;
  sections: {
    theme: Record<string, string | null>;
    sidebar: {
      collapsed: boolean;
      position: string;
      groups: unknown[] | null;
      favorites: string[];
      showFrequent: boolean;
      showRecent: boolean;
    };
    dashboard: { widgets: unknown[] | null; period: string | null };
    tables: {
      tableKey: string;
      columns: TableColumnSetting[] | null;
      density: string | null;
      view: string | null;
      pageSizeOptions: number[] | null;
    }[];
  };
}

// Portable user profile: every per-user UI setting in one file, so a person
// with two accounts sets things up once. Only layout and looks travel —
// no ids, no usage data (page visits), no permissions.
@Injectable()
export class ProfileService {
  constructor(private readonly dataSource: DataSource) {}

  async export(userId: string): Promise<ProfileExport> {
    const q = <T>(sql: string) => this.dataSource.query<T[]>(sql, [userId]);
    const [[theme], [sidebar], [dashboard], tables] = await Promise.all([
      q<Record<string, string | null>>(
        `SELECT mode, palette, primary_color AS "primaryColor",
                sidebar_style AS "sidebarStyle", density, motion
           FROM theme_settings WHERE user_id = $1`,
      ),
      q<ProfileExport['sections']['sidebar']>(
        `SELECT collapsed, position, groups, favorites,
                show_frequent AS "showFrequent", show_recent AS "showRecent"
           FROM sidebar_settings WHERE user_id = $1`,
      ),
      q<ProfileExport['sections']['dashboard']>(
        `SELECT widgets, period FROM dashboard_settings WHERE user_id = $1`,
      ),
      q<ProfileExport['sections']['tables'][number]>(
        `SELECT table_key AS "tableKey", columns, density, view,
                page_size_options AS "pageSizeOptions"
           FROM tablesync_settings WHERE user_id = $1 ORDER BY table_key`,
      ),
    ]);

    return {
      format: PROFILE_FORMAT,
      version: PROFILE_VERSION,
      exportedAt: new Date().toISOString(),
      sections: {
        // no row = every setting at its default (null)
        theme: theme ?? {
          mode: null,
          palette: null,
          primaryColor: null,
          sidebarStyle: null,
          density: null,
          motion: null,
        },
        sidebar: sidebar ?? {
          collapsed: false,
          position: 'left',
          groups: null,
          favorites: [],
          showFrequent: true,
          showRecent: true,
        },
        dashboard: dashboard ?? { widgets: null, period: null },
        tables,
      },
    };
  }

  // All sent sections in one transaction: either everything is applied or
  // nothing is. A sent section replaces that part completely.
  async import(
    userId: string,
    dto: ImportProfileDto,
  ): Promise<{ applied: ProfileSection[] }> {
    const { theme, sidebar, dashboard, tables } = dto.sections;
    assertValid(dto.sections);

    await this.dataSource.transaction(async (m) => {
      if (theme) await importTheme(m, userId, theme);
      if (sidebar) await importSidebar(m, userId, sidebar);
      if (dashboard) await importDashboard(m, userId, dashboard);
      if (tables) await importTables(m, userId, tables);
    });

    const applied = (
      ['theme', 'sidebar', 'dashboard', 'tables'] as const
    ).filter((key) => dto.sections[key] !== undefined);
    return { applied };
  }
}

// The checks the PATCH services do beyond the DTO rules
function assertValid(sections: ProfileSectionsDto): void {
  if (sections.sidebar?.groups) assertValidGroups(sections.sidebar.groups);

  const errors: FieldError[] = [];
  const widgetIds = sections.dashboard?.widgets?.map((w) => w.id) ?? [];
  if (new Set(widgetIds).size !== widgetIds.length) {
    errors.push({
      field: 'sections.dashboard.widgets',
      errors: ['widget ids must be unique'],
    });
  }
  const tableKeys = new Set<string>();
  sections.tables?.forEach((table, i) => {
    if (tableKeys.has(table.tableKey)) {
      errors.push({
        field: `sections.tables.${i}.tableKey`,
        errors: [`duplicate table "${table.tableKey}"`],
      });
    }
    tableKeys.add(table.tableKey);
    const keys = table.columns?.map((c) => c.key) ?? [];
    if (new Set(keys).size !== keys.length) {
      errors.push({
        field: `sections.tables.${i}.columns`,
        errors: ['column keys must be unique'],
      });
    }
  });
  if (errors.length > 0) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_ERROR,
      'Invalid profile file',
      errors,
    );
  }
}

const json = (value: unknown) =>
  value === null || value === undefined ? null : JSON.stringify(value);

async function importTheme(
  m: EntityManager,
  userId: string,
  t: NonNullable<ProfileSectionsDto['theme']>,
): Promise<void> {
  await m.query(
    `INSERT INTO theme_settings
       (user_id, mode, palette, primary_color, sidebar_style, density, motion)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id) DO UPDATE SET
       mode = EXCLUDED.mode, palette = EXCLUDED.palette,
       primary_color = EXCLUDED.primary_color,
       sidebar_style = EXCLUDED.sidebar_style,
       density = EXCLUDED.density, motion = EXCLUDED.motion,
       updated_at = now()`,
    [
      userId,
      t.mode ?? null,
      t.palette ?? null,
      t.primaryColor ?? null,
      t.sidebarStyle ?? null,
      t.density ?? null,
      t.motion ?? null,
    ],
  );
}

// page_visits stays: it is this account's own history, not a setting
async function importSidebar(
  m: EntityManager,
  userId: string,
  s: NonNullable<ProfileSectionsDto['sidebar']>,
): Promise<void> {
  await m.query(
    `INSERT INTO sidebar_settings
       (user_id, collapsed, position, groups, favorites, show_frequent, show_recent)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)
     ON CONFLICT (user_id) DO UPDATE SET
       collapsed = EXCLUDED.collapsed, position = EXCLUDED.position,
       groups = EXCLUDED.groups, favorites = EXCLUDED.favorites,
       show_frequent = EXCLUDED.show_frequent,
       show_recent = EXCLUDED.show_recent,
       updated_at = now()`,
    [
      userId,
      s.collapsed ?? false,
      s.position ?? 'left',
      json(s.groups),
      JSON.stringify(s.favorites ?? []),
      s.showFrequent ?? true,
      s.showRecent ?? true,
    ],
  );
}

async function importDashboard(
  m: EntityManager,
  userId: string,
  d: NonNullable<ProfileSectionsDto['dashboard']>,
): Promise<void> {
  // only the known widget keys, in a fixed shape (like PATCH)
  const widgets =
    d.widgets?.map(({ id, size, hidden }) => ({ id, size, hidden })) ?? null;
  await m.query(
    `INSERT INTO dashboard_settings (user_id, widgets, period)
     VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (user_id) DO UPDATE SET
       widgets = EXCLUDED.widgets, period = EXCLUDED.period,
       updated_at = now()`,
    [userId, json(widgets), d.period ?? null],
  );
}

// The file's tables become the user's table settings: tables not in the
// file go back to their defaults
async function importTables(
  m: EntityManager,
  userId: string,
  tables: ProfileTableDto[],
): Promise<void> {
  await m.query(`DELETE FROM tablesync_settings WHERE user_id = $1`, [userId]);
  for (const t of tables) {
    const columns =
      t.columns?.map(({ key, visible, width, pinned }) => ({
        key,
        visible,
        width,
        pinned,
      })) ?? null;
    await m.query(
      `INSERT INTO tablesync_settings
         (user_id, table_key, columns, density, view, page_size_options)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6::jsonb)`,
      [
        userId,
        t.tableKey,
        json(columns),
        t.density ?? null,
        t.view ?? null,
        json(t.pageSizeOptions),
      ],
    );
  }
}
