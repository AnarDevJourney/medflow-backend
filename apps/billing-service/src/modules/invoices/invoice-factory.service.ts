import { Injectable, Logger } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { BillingEvents } from '@medflow/contracts';
import type { EncounterClosedPayload } from '@medflow/contracts';
import { OutboxService } from '@medflow/kafka';
import { ServiceCatalogItem } from '../catalog/entities/service-catalog-item.entity';

const CLINIC_YEAR = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Baku',
  year: 'numeric',
});

// The price-list codes a visit is billed by, most specific first
// (DOC 6.6 step 2; per-department follow-up / check-up prices are our
// addition — they fall back to the clinic-wide ones)
export function visitCodes(type: string, departmentCode: string): string[] {
  const prefix =
    type === 'FOLLOW_UP'
      ? 'FOLLOWUP'
      : type === 'CHECK_UP'
        ? 'CHECKUP'
        : 'CONSULT';
  return [`${prefix}-${departmentCode}`, `${prefix}-DEFAULT`];
}

// DOC 6.6 steps 1–3: a closed visit becomes a DRAFT invoice — the visit
// line and one line per lab test, prices copied from the price list. Runs
// in the consumer's transaction (processed_events); uq_invoices_encounter
// makes a replay harmless even without it.
@Injectable()
export class InvoiceFactoryService {
  private readonly logger = new Logger(InvoiceFactoryService.name);

  constructor(private readonly outbox: OutboxService) {}

  async fromEncounter(
    p: EncounterClosedPayload,
    em: EntityManager,
  ): Promise<void> {
    // checked first so a replay does not use up an invoice number
    const [exists] = await em.query<unknown[]>(
      'SELECT 1 FROM invoices WHERE encounter_id = $1',
      [p.encounterId],
    );
    if (exists) {
      this.logger.warn(
        `Visit ${p.encounterId} already has an invoice — skipped`,
      );
      return;
    }
    const lines = await this.lines(p, em);
    const [{ nextval }] = await em.query<{ nextval: string }[]>(
      `SELECT nextval('invoice_number_seq')::text AS nextval`,
    );
    const year = CLINIC_YEAR.format(new Date(p.closedAt));
    const invoiceNumber = `INV-${year}-${nextval.padStart(6, '0')}`;

    const inserted = await em.query<{ id: string }[]>(
      `INSERT INTO invoices (invoice_number, encounter_id, appointment_id, patient_id,
         patient_name, patient_mrn, patient_email, doctor_name, department_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (encounter_id) DO NOTHING
       RETURNING id`,
      [
        invoiceNumber,
        p.encounterId,
        p.appointmentId,
        p.patientId,
        p.patientName,
        p.patientMrn,
        p.patientEmail,
        p.doctorName,
        p.departmentName,
      ],
    );
    if (inserted.length === 0) {
      this.logger.warn(
        `Visit ${p.encounterId} already has an invoice — skipped`,
      );
      return;
    }
    const invoiceId = inserted[0].id;
    for (const line of lines) {
      await em.query(
        // clock_timestamp: lines of one transaction keep their order
        `INSERT INTO invoice_items (invoice_id, service_code, description, quantity, unit_price, created_at)
         VALUES ($1, $2, $3, 1, $4, clock_timestamp())`,
        [invoiceId, line.code, line.name.slice(0, 255), line.price],
      );
    }
    // UPDATE … RETURNING through em.query answers [rows, affectedCount]
    const [[totals]] = await em.query<[{ total: string }[], number]>(
      `UPDATE invoices i
       SET subtotal = s.sum, total = s.sum - i.discount_amount, updated_at = now()
       FROM (SELECT coalesce(sum(line_total), 0) AS sum FROM invoice_items
             WHERE invoice_id = $1) s
       WHERE i.id = $1
       RETURNING i.total::text AS total`,
      [invoiceId],
    );

    await this.outbox.add(em, {
      eventType: BillingEvents.INVOICE_CREATED,
      aggregateType: 'INVOICE',
      aggregateId: invoiceId,
      actor: null,
      payload: {
        invoiceId,
        invoiceNumber,
        encounterId: p.encounterId,
        patientId: p.patientId,
        patientName: p.patientName,
        patientMrn: p.patientMrn,
        status: 'DRAFT',
        itemCount: lines.length,
        total: Number(totals.total).toFixed(2),
        currency: 'AZN',
        dueDate: null,
        cancelReason: null,
      },
    });
    this.logger.log(
      `Invoice ${invoiceNumber} drafted for visit ${p.encounterId}`,
    );
  }

  // The visit line (most specific active price) and one line per lab test
  // with an active LAB-<code> price; a test without a price is left out
  // and logged — the accountant adds it by hand on the draft
  private async lines(
    p: EncounterClosedPayload,
    em: EntityManager,
  ): Promise<{ code: string; name: string; price: string }[]> {
    const candidates = visitCodes(p.appointmentType, p.departmentCode);
    const labCodes = p.labTestCodes.map((c) => `LAB-${c}`);
    const services = await em.findBy(ServiceCatalogItem, {
      code: In([...candidates, ...labCodes]),
      isActive: true,
    });
    const byCode = new Map(services.map((s) => [s.code, s]));
    const visit = candidates.map((c) => byCode.get(c)).find(Boolean);
    const lines: { code: string; name: string; price: string }[] = [];
    if (visit)
      lines.push({ code: visit.code, name: visit.name, price: visit.price });
    else this.logger.warn(`No visit price for ${candidates.join(' / ')}`);
    for (const code of labCodes) {
      const s = byCode.get(code);
      if (s) lines.push({ code: s.code, name: s.name, price: s.price });
      else
        this.logger.warn(
          `No active price for ${code} (visit ${p.encounterId})`,
        );
    }
    return lines;
  }
}
