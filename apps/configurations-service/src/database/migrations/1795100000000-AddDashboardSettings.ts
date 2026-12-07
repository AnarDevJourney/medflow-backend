import { MigrationInterface, QueryRunner } from 'typeorm';

// configurations_db: one dashboard layout per user. widgets = ordered
// [{id, size, hidden}] (NULL = the role's default layout); period = the
// dashboard's date range (NULL = 30 days).
export class AddDashboardSettings1795100000000 implements MigrationInterface {
  name = 'AddDashboardSettings1795100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE dashboard_settings (
          user_id     uuid PRIMARY KEY,
          widgets     jsonb,
          period      varchar(10),
          created_at  timestamptz NOT NULL DEFAULT now(),
          updated_at  timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT chk_dashboard_settings_widgets CHECK (widgets IS NULL OR jsonb_typeof(widgets) = 'array'),
          CONSTRAINT chk_dashboard_settings_period  CHECK (period IN ('7d', '30d', '90d', '365d'))
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE dashboard_settings;`);
  }
}
