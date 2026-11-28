import { MigrationInterface, QueryRunner } from 'typeorm';
import { LAB_PARAMETERS, LAB_TEST_NAMES } from './seed/lab-parameters';

// Phase 8.4 — lab orders with structured results.
// - lab_test_types: Azerbaijani / Russian names.
// - lab_test_parameters: what a test measures, unit, adult reference range,
//   decimals (CBC → WBC, RBC, HGB, HCT, PLT). No rows = a text-only report.
// - lab_result_values: one value per parameter of a completed order, with
//   the unit / range / LOW-HIGH flag as they were (later range edits never
//   rewrite old results).
// - lab_orders: names of who collected / completed / cancelled (the queue
//   and the visit page show them without staff-service).
export class LabResults1794900000000 implements MigrationInterface {
  name = 'LabResults1794900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE lab_test_types
        ADD COLUMN name_az varchar(150),
        ADD COLUMN name_ru varchar(150);

      CREATE TABLE lab_test_parameters (
          test_code  varchar(20)  NOT NULL REFERENCES lab_test_types(code),
          code       varchar(20)  NOT NULL,
          name_en    varchar(100) NOT NULL,
          name_az    varchar(100),
          name_ru    varchar(100),
          unit       varchar(30),
          ref_low    numeric(10,3),
          ref_high   numeric(10,3),
          decimals   smallint     NOT NULL DEFAULT 1,
          position   smallint     NOT NULL DEFAULT 0,
          PRIMARY KEY (test_code, code),
          CONSTRAINT chk_lab_parameters_range CHECK (ref_low IS NULL OR ref_high IS NULL OR ref_low < ref_high),
          CONSTRAINT chk_lab_parameters_decimals CHECK (decimals BETWEEN 0 AND 3)
      );

      CREATE TABLE lab_result_values (
          lab_order_id   uuid         NOT NULL REFERENCES lab_orders(id) ON DELETE CASCADE,
          parameter_code varchar(20)  NOT NULL,
          name_en        varchar(100) NOT NULL,
          value          numeric(12,3) NOT NULL,
          unit           varchar(30),
          ref_low        numeric(10,3),
          ref_high       numeric(10,3),
          flag           varchar(4),
          position       smallint     NOT NULL DEFAULT 0,
          PRIMARY KEY (lab_order_id, parameter_code),
          CONSTRAINT chk_lab_result_flag CHECK (flag IN ('LOW', 'HIGH'))
      );

      ALTER TABLE lab_orders
        ADD COLUMN sample_collected_by_name varchar(200),
        ADD COLUMN completed_by_name        varchar(200),
        ADD COLUMN cancelled_by             uuid,
        ADD COLUMN cancelled_by_name        varchar(200);
      CREATE INDEX idx_lab_orders_done ON lab_orders (department_id, completed_at DESC)
        WHERE status = 'COMPLETED';
    `);

    for (const [code, az, ru] of LAB_TEST_NAMES) {
      await q.query(
        'UPDATE lab_test_types SET name_az = $2, name_ru = $3 WHERE code = $1',
        [code, az, ru],
      );
    }
    let position = 0;
    for (const [
      test,
      code,
      en,
      az,
      ru,
      unit,
      low,
      high,
      decimals,
    ] of LAB_PARAMETERS) {
      await q.query(
        `INSERT INTO lab_test_parameters
           (test_code, code, name_en, name_az, name_ru, unit, ref_low, ref_high, decimals, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [test, code, en, az, ru, unit, low, high, decimals, position++],
      );
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP INDEX idx_lab_orders_done;
      ALTER TABLE lab_orders
        DROP COLUMN sample_collected_by_name, DROP COLUMN completed_by_name,
        DROP COLUMN cancelled_by, DROP COLUMN cancelled_by_name;
      DROP TABLE lab_result_values;
      DROP TABLE lab_test_parameters;
      ALTER TABLE lab_test_types DROP COLUMN name_az, DROP COLUMN name_ru;
    `);
  }
}
