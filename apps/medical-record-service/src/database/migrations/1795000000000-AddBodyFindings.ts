import { MigrationInterface, QueryRunner } from 'typeorm';

// 3D phase — body map. A mark the doctor puts on the body model in a
// visit: region (our code, mapped to SNOMED in body-regions.ts), side,
// front / back, what it is, how bad, a note, and the point on the model
// (visual detail only; null when marked on the 2D diagram).
export class AddBodyFindings1795000000000 implements MigrationInterface {
  name = 'AddBodyFindings1795000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE body_findings (
          id            uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
          encounter_id  uuid         NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
          patient_id    uuid         NOT NULL,
          region        varchar(20)  NOT NULL,
          side          varchar(10)  NOT NULL,
          surface       varchar(10)  NOT NULL,
          finding_type  varchar(20)  NOT NULL,
          severity      varchar(10)  NOT NULL,
          pain_score    smallint,
          note          text,
          point_x       numeric(7,4),
          point_y       numeric(7,4),
          point_z       numeric(7,4),
          created_by    uuid         NOT NULL,
          created_at    timestamptz  NOT NULL DEFAULT now(),
          updated_at    timestamptz  NOT NULL DEFAULT now(),
          CONSTRAINT chk_body_findings_side CHECK (side IN ('LEFT', 'RIGHT', 'MIDLINE')),
          CONSTRAINT chk_body_findings_surface CHECK (surface IN ('ANTERIOR', 'POSTERIOR')),
          CONSTRAINT chk_body_findings_type CHECK (finding_type IN ('PAIN', 'WOUND', 'FRACTURE', 'RASH', 'SWELLING', 'BRUISE', 'BURN', 'NUMBNESS')),
          CONSTRAINT chk_body_findings_severity CHECK (severity IN ('MILD', 'MODERATE', 'SEVERE')),
          CONSTRAINT chk_body_findings_pain CHECK (
            pain_score IS NULL OR (finding_type = 'PAIN' AND pain_score BETWEEN 0 AND 10)
          ),
          CONSTRAINT chk_body_findings_point CHECK (
            (point_x IS NULL AND point_y IS NULL AND point_z IS NULL)
            OR (point_x IS NOT NULL AND point_y IS NOT NULL AND point_z IS NOT NULL)
          )
      );
      CREATE INDEX idx_body_findings_encounter ON body_findings (encounter_id, created_at);
      CREATE INDEX idx_body_findings_patient ON body_findings (patient_id, region, side);
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE body_findings`);
  }
}
