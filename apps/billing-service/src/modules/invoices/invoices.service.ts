import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, EntityManager, SelectQueryBuilder } from 'typeorm';
import {
  AppException,
  ErrorCode,
  likePattern,
  paginated,
  skipOf,
  type Paginated,
} from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import { BillingEvents } from '@medflow/contracts';
import { OutboxService } from '@medflow/kafka';
import { ServiceCatalogItem } from '../catalog/entities/service-catalog-item.entity';
import {
  AddItemDto,
  CancelInvoiceDto,
  DiscountDto,
  InvoiceQueryDto,
  UpdateItemDto,
} from './dto/invoice.dto';
import { InvoiceItem } from './entities/invoice-item.entity';
import { Invoice, InvoiceStatus } from './entities/invoice.entity';
import { InvoiceResponse, toInvoiceResponses } from './invoice.mapper';

const DUE_DAYS = 14;
const MAX_QUANTITY = 99;
const money = (v: string | number) => Number(v).toFixed(2);
const cents = (v: string | number) => Math.round(Number(v) * 100);

// Clinic calendar (Asia/Baku, UTC+4 all year)
export const clinicToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' }).format(
    new Date(),
  );
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const rule = (message: string, reason: string, field?: string) =>
  new AppException(
    HttpStatus.UNPROCESSABLE_ENTITY,
    ErrorCode.BUSINESS_RULE,
    message,
    field ? { reason, field } : { reason },
  );

export interface InvoiceCounts {
  DRAFT: number;
  ISSUED: number;
  PARTIALLY_PAID: number;
  PAID: number;
  CANCELLED: number;
  UNPAID: number;
  OVERDUE: number;
}

// DOC 6.6 steps 4, 5, 7 — the accountant's side of an invoice. A DRAFT can
// be changed (lines, quantities, discount); issuing freezes it (only
// payments and cancellation after that). Every change locks the invoice
// row; totals are recomputed here and the database CHECK guards them.
@Injectable()
export class InvoicesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
  ) {}

  async list(query: InvoiceQueryDto): Promise<Paginated<InvoiceResponse>> {
    const [rows, total] = await this.listQuery(query)
      .skip(skipOf(query))
      .take(query.limit)
      .getManyAndCount();
    return paginated(
      await toInvoiceResponses(this.dataSource.manager, rows),
      total,
      query,
    );
  }

  // The list's query without paging (status tab, search, dates, sort).
  // The table export (InvoicesExportSource) streams this same query.
  listQuery(query: InvoiceQueryDto): SelectQueryBuilder<Invoice> {
    const qb = this.dataSource.manager.createQueryBuilder(Invoice, 'i');
    const today = clinicToday();
    switch (query.status) {
      case undefined:
        break;
      case 'UNPAID':
        qb.andWhere(`i.status IN ('ISSUED', 'PARTIALLY_PAID')`);
        break;
      case 'OVERDUE':
        qb.andWhere(
          `i.status IN ('ISSUED', 'PARTIALLY_PAID') AND i.due_date < :today`,
          {
            today,
          },
        );
        break;
      default:
        qb.andWhere('i.status = :status', { status: query.status });
    }
    if (query.search) {
      qb.andWhere(
        '(i.invoice_number ILIKE :q OR i.patient_name ILIKE :q OR i.patient_mrn ILIKE :q)',
        { q: likePattern(query.search) },
      );
    }
    if (query.patientId)
      qb.andWhere('i.patient_id = :p', { p: query.patientId });
    if (query.from) qb.andWhere('i.created_at >= :from', { from: query.from });
    if (query.to) qb.andWhere('i.created_at <= :to', { to: query.to });
    const [field, order] = (query.sort ?? 'createdAt:desc').split(':') as [
      'createdAt' | 'total' | 'dueDate',
      'asc' | 'desc',
    ];
    const column = {
      createdAt: 'i.createdAt',
      total: 'i.total',
      dueDate: 'i.dueDate',
    }[field];
    return qb
      .orderBy(column, order === 'asc' ? 'ASC' : 'DESC', 'NULLS LAST')
      .addOrderBy('i.invoiceNumber', 'DESC');
  }

  // For the status tabs
  async counts(): Promise<InvoiceCounts> {
    const [row] = await this.dataSource.query<InvoiceCounts[]>(
      `SELECT count(*) FILTER (WHERE status = 'DRAFT')::int AS "DRAFT",
              count(*) FILTER (WHERE status = 'ISSUED')::int AS "ISSUED",
              count(*) FILTER (WHERE status = 'PARTIALLY_PAID')::int AS "PARTIALLY_PAID",
              count(*) FILTER (WHERE status = 'PAID')::int AS "PAID",
              count(*) FILTER (WHERE status = 'CANCELLED')::int AS "CANCELLED",
              count(*) FILTER (WHERE status IN ('ISSUED', 'PARTIALLY_PAID'))::int AS "UNPAID",
              count(*) FILTER (WHERE status IN ('ISSUED', 'PARTIALLY_PAID')
                                 AND due_date < $1)::int AS "OVERDUE"
       FROM invoices`,
      [clinicToday()],
    );
    return row;
  }

  async findOne(id: string): Promise<InvoiceResponse> {
    const em = this.dataSource.manager;
    const row = await em.findOneBy(Invoice, { id });
    if (!row) throw notFound();
    return this.one(em, row);
  }

  // A price-list service on a draft (its name and price as of now). The
  // same service again adds to its quantity.
  async addItem(id: string, dto: AddItemDto): Promise<InvoiceResponse> {
    return this.dataSource.transaction(async (em) => {
      const invoice = await lockedDraft(em, id);
      const service = await em.findOneBy(ServiceCatalogItem, {
        code: dto.serviceCode,
      });
      if (!service) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_ERROR,
          'Unknown service',
          { field: 'serviceCode' },
        );
      }
      if (!service.isActive) {
        throw rule(
          'This service is switched off in the price list',
          'SERVICE_INACTIVE',
          'serviceCode',
        );
      }
      const quantity = dto.quantity ?? 1;
      const existing = await em.findOneBy(InvoiceItem, {
        invoiceId: invoice.id,
        serviceCode: service.code,
      });
      if (existing) {
        if (existing.quantity + quantity > MAX_QUANTITY) {
          throw rule(
            `At most ${MAX_QUANTITY} of one service`,
            'QUANTITY_TOO_HIGH',
            'quantity',
          );
        }
        await em.update(
          InvoiceItem,
          { id: existing.id },
          { quantity: existing.quantity + quantity },
        );
      } else {
        await em.query(
          `INSERT INTO invoice_items (invoice_id, service_code, description, quantity, unit_price, created_at)
           VALUES ($1, $2, $3, $4, $5, clock_timestamp())`,
          [
            invoice.id,
            service.code,
            service.name.slice(0, 255),
            quantity,
            service.price,
          ],
        );
      }
      return this.recompute(em, invoice);
    });
  }

  async updateItem(
    id: string,
    itemId: string,
    dto: UpdateItemDto,
  ): Promise<InvoiceResponse> {
    return this.dataSource.transaction(async (em) => {
      const invoice = await lockedDraft(em, id);
      const item = await itemOf(em, invoice, itemId);
      await em.update(InvoiceItem, { id: item.id }, { quantity: dto.quantity });
      return this.recompute(em, invoice);
    });
  }

  async removeItem(id: string, itemId: string): Promise<InvoiceResponse> {
    return this.dataSource.transaction(async (em) => {
      const invoice = await lockedDraft(em, id);
      const item = await itemOf(em, invoice, itemId);
      await em.delete(InvoiceItem, { id: item.id });
      return this.recompute(em, invoice);
    });
  }

  async discount(id: string, dto: DiscountDto): Promise<InvoiceResponse> {
    return this.dataSource.transaction(async (em) => {
      const invoice = await lockedDraft(em, id);
      invoice.discountAmount = money(dto.discountAmount);
      return this.recompute(em, invoice);
    });
  }

  // DRAFT → ISSUED: frozen from now on, to be paid within 14 days
  async issue(id: string, actor: CurrentUserData): Promise<InvoiceResponse> {
    return this.dataSource.transaction(async (em) => {
      const invoice = await lockedDraft(em, id, 'issue');
      const lines = await em.countBy(InvoiceItem, { invoiceId: invoice.id });
      if (lines === 0)
        throw rule('Add at least one line before issuing', 'NO_ITEMS');
      invoice.status = InvoiceStatus.ISSUED;
      invoice.issuedAt = new Date();
      invoice.dueDate = addDays(clinicToday(), DUE_DAYS);
      const saved = await em.save(invoice);
      await this.event(em, BillingEvents.INVOICE_ISSUED, saved, lines, actor);
      return this.one(em, saved);
    });
  }

  // A draft, or an issued invoice nobody has paid anything on (DOC 6.6
  // step 7). Paid money is never silently dropped.
  async cancel(
    id: string,
    dto: CancelInvoiceDto,
    actor: CurrentUserData,
  ): Promise<InvoiceResponse> {
    return this.dataSource.transaction(async (em) => {
      const invoice = await locked(em, id);
      if (invoice.status === InvoiceStatus.CANCELLED) {
        throw invalidStatus(invoice, 'cancel');
      }
      if (cents(invoice.paidAmount) > 0) {
        throw rule(
          'This invoice has payments — it cannot be cancelled',
          'HAS_PAYMENTS',
        );
      }
      invoice.status = InvoiceStatus.CANCELLED;
      invoice.cancelledAt = new Date();
      invoice.cancelReason = dto.reason;
      const saved = await em.save(invoice);
      const lines = await em.countBy(InvoiceItem, { invoiceId: invoice.id });
      await this.event(
        em,
        BillingEvents.INVOICE_CANCELLED,
        saved,
        lines,
        actor,
      );
      return this.one(em, saved);
    });
  }

  // subtotal = Σ lines; the discount may not exceed it (the CHECK would
  // fail with a database error otherwise — say it in words first)
  private async recompute(
    em: EntityManager,
    invoice: Invoice,
  ): Promise<InvoiceResponse> {
    const [{ sum }] = await em.query<{ sum: string }[]>(
      'SELECT coalesce(sum(line_total), 0)::text AS sum FROM invoice_items WHERE invoice_id = $1',
      [invoice.id],
    );
    if (cents(invoice.discountAmount) > cents(sum)) {
      throw rule(
        `The discount can be at most ${money(sum)} ${invoice.currency}`,
        'DISCOUNT_TOO_HIGH',
        'discountAmount',
      );
    }
    invoice.subtotal = money(sum);
    invoice.total = money((cents(sum) - cents(invoice.discountAmount)) / 100);
    const saved = await em.save(invoice);
    return this.one(em, saved);
  }

  private async one(
    em: EntityManager,
    invoice: Invoice,
  ): Promise<InvoiceResponse> {
    const [response] = await toInvoiceResponses(em, [invoice]);
    return response;
  }

  private event(
    em: EntityManager,
    eventType:
      | typeof BillingEvents.INVOICE_ISSUED
      | typeof BillingEvents.INVOICE_CANCELLED,
    invoice: Invoice,
    itemCount: number,
    actor: CurrentUserData,
  ) {
    return this.outbox.add(em, {
      eventType,
      aggregateType: 'INVOICE',
      aggregateId: invoice.id,
      actor,
      payload: {
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        encounterId: invoice.encounterId,
        patientId: invoice.patientId,
        patientName: invoice.patientName,
        patientMrn: invoice.patientMrn,
        status: invoice.status,
        itemCount,
        total: money(invoice.total),
        currency: 'AZN',
        dueDate: invoice.dueDate,
        cancelReason: invoice.cancelReason,
      },
    });
  }
}

const notFound = () =>
  new AppException(
    HttpStatus.NOT_FOUND,
    ErrorCode.NOT_FOUND,
    'Invoice not found',
  );

const invalidStatus = (invoice: Invoice, action: string) =>
  new AppException(
    HttpStatus.CONFLICT,
    ErrorCode.INVALID_STATUS,
    `Cannot ${action} an invoice that is ${invoice.status}`,
    { status: invoice.status },
  );

async function locked(em: EntityManager, id: string): Promise<Invoice> {
  const invoice = await em.findOne(Invoice, {
    where: { id },
    lock: { mode: 'pessimistic_write' },
  });
  if (!invoice) throw notFound();
  return invoice;
}

// Only a draft changes
async function lockedDraft(
  em: EntityManager,
  id: string,
  action = 'change',
): Promise<Invoice> {
  const invoice = await locked(em, id);
  if (invoice.status !== InvoiceStatus.DRAFT)
    throw invalidStatus(invoice, action);
  return invoice;
}

async function itemOf(
  em: EntityManager,
  invoice: Invoice,
  itemId: string,
): Promise<InvoiceItem> {
  const item = await em.findOneBy(InvoiceItem, {
    id: itemId,
    invoiceId: invoice.id,
  });
  if (!item) {
    throw new AppException(
      HttpStatus.NOT_FOUND,
      ErrorCode.NOT_FOUND,
      'Invoice line not found',
    );
  }
  return item;
}
