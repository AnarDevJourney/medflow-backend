import { MigrationInterface, QueryRunner } from 'typeorm';

// file_db — DATABASE.md §9 (metadata only, bytes live in MinIO) +
// outbox_events (publishes file.events).
// Our additions for direct-to-MinIO uploads (presigned POST):
//   status        PENDING (row + presigned POST handed out, bytes not
//                 verified yet) → AVAILABLE (object checked: exists, size,
//                 type from magic bytes) or FAILED (check failed, object
//                 removed). Only AVAILABLE, not deleted files are ever
//                 listed or downloadable.
//   patient_name / patient_mrn  snapshots for the events (audit trail)
//   uploaded_at   when it became AVAILABLE
//   deleted_by / deleted_by_name  who soft-deleted it
//   purged_at     when the cleanup job removed the object (row kept —
//                 nothing clinical is hard-deleted)
//   failure_reason  why the check failed (FAILED rows)
export class AddFiles1795500000000 implements MigrationInterface {
  name = 'AddFiles1795500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TYPE file_category   AS ENUM ('LAB_RESULT', 'PATIENT_DOCUMENT', 'AVATAR');
      CREATE TYPE file_owner_type AS ENUM ('PATIENT', 'LAB_ORDER', 'USER');
      CREATE TYPE file_status     AS ENUM ('PENDING', 'AVAILABLE', 'FAILED');

      CREATE TABLE files (
          id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          bucket            varchar(63)  NOT NULL,
          object_key        varchar(500) NOT NULL,
          original_name     varchar(255) NOT NULL,
          mime_type         varchar(100) NOT NULL,
          size_bytes        bigint NOT NULL,
          category          file_category   NOT NULL,
          owner_type        file_owner_type NOT NULL,
          owner_id          uuid NOT NULL,
          patient_id        uuid,
          patient_name      varchar(200),
          patient_mrn       varchar(20),
          description       varchar(255),
          status            file_status NOT NULL DEFAULT 'PENDING',
          failure_reason    varchar(50),
          uploaded_by       uuid NOT NULL,
          uploaded_by_name  varchar(200) NOT NULL,
          uploaded_at       timestamptz,
          deleted_at        timestamptz,
          deleted_by        uuid,
          deleted_by_name   varchar(200),
          purged_at         timestamptz,
          created_at        timestamptz NOT NULL DEFAULT now(),
          updated_at        timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT uq_files_object UNIQUE (bucket, object_key),
          CONSTRAINT chk_files_size CHECK (size_bytes > 0 AND size_bytes <= 20971520),
          CONSTRAINT chk_files_patient CHECK (category = 'AVATAR' OR patient_id IS NOT NULL),
          CONSTRAINT chk_files_available CHECK (status <> 'AVAILABLE' OR uploaded_at IS NOT NULL)
      );
      CREATE INDEX idx_files_owner   ON files (owner_type, owner_id, created_at DESC) WHERE deleted_at IS NULL;
      CREATE INDEX idx_files_patient ON files (patient_id, created_at DESC) WHERE deleted_at IS NULL;
      CREATE INDEX idx_files_pending ON files (created_at) WHERE status <> 'AVAILABLE';
      CREATE INDEX idx_files_deleted ON files (deleted_at) WHERE deleted_at IS NOT NULL AND purged_at IS NULL;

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
      DROP TABLE files;
      DROP TYPE file_status;
      DROP TYPE file_owner_type;
      DROP TYPE file_category;
    `);
  }
}
