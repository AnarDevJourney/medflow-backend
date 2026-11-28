import { MigrationInterface, QueryRunner } from 'typeorm';
import { MEDICATION_FORMS, MEDICATIONS } from './seed/medications';

// Phase 8.3 — prescriptions with a medication catalogue.
// - medications: one row per drug and form (INN name, az/ru names, brands,
//   therapeutic class, allergy groups for the allergy check, defaults for
//   the prescription line). search_text = every name + brands, folded like
//   ICD-10 (icd10_fold), trigram-indexed for the autocomplete.
// - prescription_items: the catalogue drug (null = typed by hand), its form
//   and the line order. prescriptions: when it was cancelled.
export class AddMedications1794800000000 implements MigrationInterface {
  name = 'AddMedications1794800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TYPE medication_form AS ENUM (${MEDICATION_FORMS.map((f) => `'${f}'`).join(', ')});

      CREATE TABLE medications (
          id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          name                  varchar(150) NOT NULL,
          name_az               varchar(150),
          name_ru               varchar(150),
          brand_names           text[]       NOT NULL DEFAULT '{}',
          drug_class            varchar(40)  NOT NULL,
          allergy_groups        text[]       NOT NULL DEFAULT '{}',
          form                  medication_form NOT NULL,
          default_dosage        varchar(50),
          default_route         medication_route NOT NULL DEFAULT 'ORAL',
          default_times_per_day smallint,
          default_duration_days smallint,
          is_active             boolean      NOT NULL DEFAULT true,
          search_text           text         NOT NULL DEFAULT '',
          created_at            timestamptz  NOT NULL DEFAULT now(),
          updated_at            timestamptz  NOT NULL DEFAULT now(),
          CONSTRAINT uq_medications_name_form UNIQUE (name, form),
          CONSTRAINT chk_medications_times CHECK (default_times_per_day BETWEEN 1 AND 24),
          CONSTRAINT chk_medications_days CHECK (default_duration_days BETWEEN 1 AND 365)
      );
      CREATE INDEX idx_medications_search_trgm ON medications USING gin (search_text gin_trgm_ops);

      ALTER TABLE prescription_items
        ADD COLUMN medication_id uuid REFERENCES medications(id),
        ADD COLUMN form          medication_form,
        ADD COLUMN position      smallint NOT NULL DEFAULT 0;
      CREATE INDEX idx_prescription_items_medication ON prescription_items (medication_id);

      ALTER TABLE prescriptions ADD COLUMN cancelled_at timestamptz;
      CREATE INDEX idx_prescriptions_encounter ON prescriptions (encounter_id);
    `);

    await q.query(
      `INSERT INTO medications (name, name_az, name_ru, brand_names, drug_class,
         allergy_groups, form, default_dosage, default_route,
         default_times_per_day, default_duration_days)
       SELECT m->>'name', m->>'az', m->>'ru',
              ARRAY(SELECT jsonb_array_elements_text(m->'brands')),
              m->>'cls',
              ARRAY(SELECT jsonb_array_elements_text(m->'groups')),
              (m->>'form')::medication_form, m->>'dosage',
              (m->>'route')::medication_route,
              (m->>'times')::smallint, (m->>'days')::smallint
       FROM jsonb_array_elements($1::jsonb) m`,
      [
        JSON.stringify(
          MEDICATIONS.map(
            ([
              name,
              az,
              ru,
              brands,
              cls,
              groups,
              form,
              dosage,
              route,
              times,
              days,
            ]) => ({
              name,
              az,
              ru,
              brands,
              cls,
              groups,
              form,
              dosage,
              route,
              times,
              days,
            }),
          ),
        ),
      ],
    );
    await q.query(`
      UPDATE medications SET search_text = icd10_fold(
        name || ' ' || coalesce(name_az, '') || ' ' || coalesce(name_ru, '') ||
        ' ' || array_to_string(brand_names, ' '));
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP INDEX idx_prescriptions_encounter;
      ALTER TABLE prescriptions DROP COLUMN cancelled_at;
      DROP INDEX idx_prescription_items_medication;
      ALTER TABLE prescription_items
        DROP COLUMN medication_id, DROP COLUMN form, DROP COLUMN position;
      DROP TABLE medications;
      DROP TYPE medication_form;
    `);
  }
}
