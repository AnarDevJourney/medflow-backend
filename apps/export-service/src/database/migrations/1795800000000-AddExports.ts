import { MigrationInterface, QueryRunner } from 'typeorm';

// export_db: background exports (export_jobs) + outbox_events (publishes
// export.events). A sync export (small, streamed to the browser) has no
// row; it only leaves an export.completed event for the audit trail.
//   status       PENDING → PROCESSING → READY → EXPIRED (file removed)
//                                     ↘ FAILED | CANCELLED
//   request      what the user asked for: the table's filters, scope,
//                ids / page, columns with their headers and value labels
//   actor        who asked (id, role, name, permissions) — the owning
//                service applies the same "own rows" rules as on screen
//   processed_rows / total_rows   progress ("12 000 / 50 000")
export class AddExports1795800000000 implements MigrationInterface {
  name = 'AddExports1795800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE export_jobs (
          id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id         uuid         NOT NULL,
          resource        varchar(40)  NOT NULL,
          format          varchar(4)   NOT NULL,
          locale          varchar(2)   NOT NULL,
          scope           varchar(10)  NOT NULL,
          request         jsonb        NOT NULL,
          actor           jsonb        NOT NULL,
          status          varchar(12)  NOT NULL DEFAULT 'PENDING',
          total_rows      integer      NOT NULL,
          processed_rows  integer      NOT NULL DEFAULT 0,
          file_name       varchar(120) NOT NULL,
          object_key      varchar(300),
          size_bytes      bigint,
          error_code      varchar(40),
          error_message   varchar(500),
          attempts        integer      NOT NULL DEFAULT 0,
          created_at      timestamptz  NOT NULL DEFAULT now(),
          started_at      timestamptz,
          finished_at     timestamptz,
          expires_at      timestamptz,
          updated_at      timestamptz  NOT NULL DEFAULT now(),
          CONSTRAINT chk_export_jobs_status CHECK (status IN
            ('PENDING', 'PROCESSING', 'READY', 'FAILED', 'CANCELLED', 'EXPIRED')),
          CONSTRAINT chk_export_jobs_format CHECK (format IN ('xlsx', 'csv')),
          CONSTRAINT chk_export_jobs_locale CHECK (locale IN ('az', 'ru', 'en')),
          CONSTRAINT chk_export_jobs_scope CHECK (scope IN ('selected', 'page', 'all')),
          CONSTRAINT chk_export_jobs_rows CHECK (processed_rows >= 0 AND total_rows >= 0),
          CONSTRAINT chk_export_jobs_ready_has_file CHECK
            (status <> 'READY' OR (object_key IS NOT NULL AND expires_at IS NOT NULL))
      );
      CREATE INDEX idx_export_jobs_user ON export_jobs (user_id, created_at DESC);
      CREATE INDEX idx_export_jobs_active ON export_jobs (user_id) WHERE status IN ('PENDING', 'PROCESSING');
      CREATE INDEX idx_export_jobs_expiry ON export_jobs (expires_at) WHERE status = 'READY';

      CREATE TABLE outbox_events (
          id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          topic           varchar(100) NOT NULL,
          event_type      varchar(100) NOT NULL,
          aggregate_type  varchar(50)  NOT NULL,
          aggregate_id    uuid         NOT NULL,
          payload         jsonb        NOT NULL,
          occurred_at     timestamptz  NOT NULL DEFAULT now(),
          published_at    timestamptz,
          attempts        integer      NOT NULL DEFAULT 0,
          last_error      text
      );
      CREATE INDEX idx_outbox_unpublished ON outbox_events (occurred_at) WHERE published_at IS NULL;
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TABLE outbox_events;
      DROP TABLE export_jobs;
    `);
  }
}
