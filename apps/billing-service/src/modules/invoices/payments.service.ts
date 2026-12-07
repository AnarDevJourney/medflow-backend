import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AppException, ErrorCode } from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import { BillingEvents } from '@medflow/contracts';
import type { InvoicePayload } from '@medflow/contracts';
import { OutboxService } from '@medflow/kafka';
import { CreatePaymentDto, PaymentPartDto } from './dto/payment.dto';
import { InvoiceItem } from './entities/invoice-item.entity';
import { Invoice, InvoiceStatus } from './entities/invoice.entity';
import { Payment } from './entities/payment.entity';
import { InvoiceResponse, toInvoiceResponses } from './invoice.mapper';

const cents = (v: string | number) => Math.round(Number(v) * 100);
const money = (c: number) => (c / 100).toFixed(2);

// DOC 6.6 step 6 — payments (desk, accountant). The invoice row is locked
// (SELECT … FOR UPDATE) while the amount is checked and paid_amount
// updated: two cashiers paying the same invoice at once queue up and the
// second sees the first one's payment. More than the balance is refused.
// A split payment (part card, part cash) is one call: every part is its
// own payments row (reports by method stay right), all or none are saved,
// and their sum is checked against the balance.
@Injectable()
export class PaymentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
  ) {}

  async create(
    invoiceId: string,
    dto: CreatePaymentDto,
    actor: CurrentUserData,
  ): Promise<InvoiceResponse> {
    const parts = this.parts(dto);
    return this.dataSource.transaction(async (em) => {
      const invoice = await em.findOne(Invoice, {
        where: { id: invoiceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!invoice) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ErrorCode.NOT_FOUND,
          'Invoice not found',
        );
      }
      if (
        invoice.status !== InvoiceStatus.ISSUED &&
        invoice.status !== InvoiceStatus.PARTIALLY_PAID
      ) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_STATUS,
          invoice.status === InvoiceStatus.DRAFT
            ? 'Issue the invoice before taking a payment'
            : `Cannot pay an invoice that is ${invoice.status}`,
          { status: invoice.status },
        );
      }
      const balance = cents(invoice.total) - cents(invoice.paidAmount);
      const amount = parts.reduce((sum, p) => sum + cents(p.amount), 0);
      if (amount > balance) {
        throw new AppException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          ErrorCode.BUSINESS_RULE,
          `At most ${money(balance)} ${invoice.currency} is still owed`,
          {
            reason: 'AMOUNT_EXCEEDS_BALANCE',
            field: dto.parts ? 'parts' : 'amount',
            balance: money(balance),
          },
        );
      }
      const payments = await em.save(
        parts.map((p) =>
          em.create(Payment, {
            invoiceId: invoice.id,
            amount: money(cents(p.amount)),
            method: p.method,
            reference: p.reference ?? null,
            receivedBy: actor.id,
            receivedByName: actor.name,
          }),
        ),
      );
      const before = cents(invoice.paidAmount);
      const paid = before + amount;
      invoice.paidAmount = money(paid);
      invoice.status =
        paid === cents(invoice.total)
          ? InvoiceStatus.PAID
          : InvoiceStatus.PARTIALLY_PAID;
      const saved = await em.save(invoice);
      const items = await em.find(InvoiceItem, {
        where: { invoiceId: invoice.id },
        order: { createdAt: 'ASC', id: 'ASC' },
      });

      const base: InvoicePayload = {
        invoiceId: saved.id,
        invoiceNumber: saved.invoiceNumber,
        encounterId: saved.encounterId,
        patientId: saved.patientId,
        patientName: saved.patientName,
        patientMrn: saved.patientMrn,
        status: saved.status,
        itemCount: items.length,
        total: money(cents(saved.total)),
        currency: 'AZN',
        dueDate: saved.dueDate,
        cancelReason: null,
      };
      // one payment.received per part; paidAmount / balance after that part
      let running = before;
      for (const payment of payments) {
        running += cents(payment.amount);
        await this.outbox.add(em, {
          eventType: BillingEvents.PAYMENT_RECEIVED,
          aggregateType: 'INVOICE',
          aggregateId: saved.id,
          actor,
          payload: {
            ...base,
            paymentId: payment.id,
            amount: payment.amount,
            method: payment.method,
            paidAmount: money(running),
            balance: money(cents(saved.total) - running),
          },
        });
      }
      if (saved.status === InvoiceStatus.PAID) {
        await this.paidEvent(em, saved, base, items, actor);
      }
      const [response] = await toInvoiceResponses(em, [saved]);
      return response;
    });
  }

  // { amount, method } or { parts }: never both
  private parts(dto: CreatePaymentDto): PaymentPartDto[] {
    if (!dto.parts) {
      return [
        { amount: dto.amount!, method: dto.method!, reference: dto.reference },
      ];
    }
    if (
      dto.amount !== undefined ||
      dto.method !== undefined ||
      dto.reference !== undefined
    ) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Validation failed',
        [
          {
            field: 'parts',
            errors: ['send either amount/method/reference or parts, not both'],
          },
        ],
      );
    }
    return dto.parts;
  }

  // The receipt: what was billed and every payment
  private async paidEvent(
    em: EntityManager,
    invoice: Invoice,
    base: InvoicePayload,
    items: InvoiceItem[],
    actor: CurrentUserData,
  ) {
    const payments = await em.find(Payment, {
      where: { invoiceId: invoice.id },
      order: { paidAt: 'ASC', id: 'ASC' },
    });
    await this.outbox.add(em, {
      eventType: BillingEvents.INVOICE_PAID,
      aggregateType: 'INVOICE',
      aggregateId: invoice.id,
      actor,
      payload: {
        ...base,
        patientEmail: invoice.patientEmail,
        doctorName: invoice.doctorName,
        departmentName: invoice.departmentName,
        paidAt: new Date().toISOString(),
        subtotal: money(cents(invoice.subtotal)),
        discountAmount: money(cents(invoice.discountAmount)),
        lines: items.map((i) => ({
          description: i.description,
          quantity: i.quantity,
          unitPrice: money(cents(i.unitPrice)),
          lineTotal: money(cents(i.unitPrice) * i.quantity),
        })),
        payments: payments.map((p) => ({
          amount: money(cents(p.amount)),
          method: p.method,
          paidAt: p.paidAt.toISOString(),
        })),
      },
    });
  }
}
