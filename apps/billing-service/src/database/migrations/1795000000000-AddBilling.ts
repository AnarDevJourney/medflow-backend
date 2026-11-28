import { MigrationInterface, QueryRunner } from 'typeorm';
import { SERVICE_CATALOG } from './seed/service-catalog';

// billing_db — DATABASE.md §8 (price list, invoices, items, payments) +
// outbox_events (publishes billing.events) + processed_events (consumes
// encounter.closed, phase 9.2).
// Our additions: service_catalog.name_az / name_ru (the UI and printed
// invoices in the viewer's language), updated_by_name (who changed a price).
export class AddBilling1795000000000 implements MigrationInterface {
  name = 'AddBilling1795000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TYPE service_category AS ENUM ('CONSULTATION', 'LAB_TEST', 'OTHER');
      CREATE TYPE invoice_status   AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED');
      CREATE TYPE payment_method   AS ENUM ('CASH', 'CARD', 'BANK_TRANSFER');

      CREATE SEQUENCE invoice_number_seq START 1;

      CREATE TABLE service_catalog (
          code            varchar(30)  PRIMARY KEY,
          name            varchar(150) NOT NULL,
          name_az         varchar(150),
          name_ru         varchar(150),
          category        service_category NOT NULL,
          price           numeric(10,2) NOT NULL,
          is_active       boolean NOT NULL DEFAULT true,
          updated_by      uuid,
          updated_by_name varchar(200),
          created_at      timestamptz NOT NULL DEFAULT now(),
          updated_at      timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT chk_service_catalog_price CHECK (price >= 0)
      );

      CREATE TABLE invoices (
          id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          invoice_number   varchar(20) NOT NULL,
          encounter_id     uuid NOT NULL,
          appointment_id   uuid NOT NULL,
          patient_id       uuid NOT NULL,
          patient_name     varchar(200) NOT NULL,
          patient_mrn      varchar(20)  NOT NULL,
          patient_email    varchar(255),
          doctor_name      varchar(200) NOT NULL,
          department_name  varchar(100) NOT NULL,
          status           invoice_status NOT NULL DEFAULT 'DRAFT',
          subtotal         numeric(12,2) NOT NULL DEFAULT 0,
          discount_amount  numeric(12,2) NOT NULL DEFAULT 0,
          total            numeric(12,2) NOT NULL DEFAULT 0,
          paid_amount      numeric(12,2) NOT NULL DEFAULT 0,
          currency         char(3) NOT NULL DEFAULT 'AZN',
          issued_at        timestamptz,
          due_date         date,
          cancelled_at     timestamptz,
          cancel_reason    varchar(500),
          created_at       timestamptz NOT NULL DEFAULT now(),
          updated_at       timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT uq_invoices_number UNIQUE (invoice_number),
          CONSTRAINT uq_invoices_encounter UNIQUE (encounter_id),
          CONSTRAINT chk_invoices_amounts CHECK (
              discount_amount >= 0 AND discount_amount <= subtotal
              AND total = subtotal - discount_amount
              AND paid_amount >= 0 AND paid_amount <= total
          ),
          CONSTRAINT chk_invoices_issued CHECK (status IN ('DRAFT', 'CANCELLED') OR issued_at IS NOT NULL)
      );
      CREATE INDEX idx_invoices_status_created ON invoices (status, created_at DESC);
      CREATE INDEX idx_invoices_patient ON invoices (patient_id, created_at DESC);
      CREATE INDEX idx_invoices_created_at ON invoices (created_at DESC);

      CREATE TABLE invoice_items (
          id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          invoice_id    uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
          service_code  varchar(30)  NOT NULL REFERENCES service_catalog(code),
          description   varchar(255) NOT NULL,
          quantity      smallint NOT NULL DEFAULT 1,
          unit_price    numeric(10,2) NOT NULL,
          line_total    numeric(12,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
          created_at    timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT chk_invoice_items_qty CHECK (quantity > 0),
          CONSTRAINT chk_invoice_items_price CHECK (unit_price >= 0)
      );
      CREATE INDEX idx_invoice_items_invoice ON invoice_items (invoice_id);

      CREATE TABLE payments (
          id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          invoice_id        uuid NOT NULL REFERENCES invoices(id),
          amount            numeric(12,2) NOT NULL,
          method            payment_method NOT NULL,
          reference         varchar(100),
          received_by       uuid NOT NULL,
          received_by_name  varchar(200) NOT NULL,
          paid_at           timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT chk_payments_amount CHECK (amount > 0)
      );
      CREATE INDEX idx_payments_invoice ON payments (invoice_id);
      CREATE INDEX idx_payments_paid_at ON payments (paid_at);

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

      CREATE TABLE processed_events (
          event_id      uuid PRIMARY KEY,
          event_type    varchar(100) NOT NULL,
          processed_at  timestamptz  NOT NULL DEFAULT now()
      );
    `);
    for (const [code, name, az, ru, category, price] of SERVICE_CATALOG) {
      await q.query(
        `INSERT INTO service_catalog (code, name, name_az, name_ru, category, price)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [code, name, az, ru, category, price],
      );
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TABLE processed_events;
      DROP TABLE outbox_events;
      DROP TABLE payments;
      DROP TABLE invoice_items;
      DROP TABLE invoices;
      DROP TABLE service_catalog;
      DROP SEQUENCE invoice_number_seq;
      DROP TYPE payment_method;
      DROP TYPE invoice_status;
      DROP TYPE service_category;
    `);
  }
}
