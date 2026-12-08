import { Injectable } from '@nestjs/common';
import type { ExportColumnDef, ExportRow, ExportSource } from '@medflow/common';
import { InvoiceQueryDto } from '../invoices/dto/invoice.dto';
import { Invoice, InvoiceStatus } from '../invoices/entities/invoice.entity';
import { InvoicesService } from '../invoices/invoices.service';

const cents = (v: string) => Math.round(Number(v) * 100);
const money = (c: number) => (c / 100).toFixed(2);

const clinicToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' }).format(
    new Date(),
  );

const UNPAID: readonly InvoiceStatus[] = [
  InvoiceStatus.ISSUED,
  InvoiceStatus.PARTIALLY_PAID,
];

// Export of the invoices table: the same query as GET /invoices (tab,
// search, dates, sort). Amounts are exact decimal strings → real numbers
// in the file.
@Injectable()
export class InvoicesExportSource implements ExportSource<
  InvoiceQueryDto,
  Invoice
> {
  readonly resource = 'invoices';
  readonly queryDto = InvoiceQueryDto;
  readonly idColumn = 'i.id';
  readonly columns: readonly ExportColumnDef[] = [
    { key: 'number', type: 'text' },
    { key: 'patient', type: 'text' },
    { key: 'mrn', type: 'text' },
    { key: 'visit', type: 'text' },
    { key: 'department', type: 'text' },
    { key: 'doctor', type: 'text' },
    { key: 'subtotal', type: 'money' },
    { key: 'discount', type: 'money' },
    { key: 'total', type: 'money' },
    { key: 'paid', type: 'money' },
    { key: 'balance', type: 'money' },
    { key: 'status', type: 'enum' },
    { key: 'overdue', type: 'boolean' },
    { key: 'issuedAt', type: 'datetime' },
    { key: 'dueDate', type: 'date' },
    { key: 'createdAt', type: 'datetime' },
  ];

  private today = clinicToday();

  constructor(private readonly invoices: InvoicesService) {}

  build(query: InvoiceQueryDto) {
    this.today = clinicToday();
    return this.invoices.listQuery(query);
  }

  toRow(inv: Invoice): ExportRow {
    const unpaid = UNPAID.includes(inv.status);
    return {
      number: inv.invoiceNumber,
      patient: inv.patientName,
      mrn: inv.patientMrn,
      visit: `${inv.departmentName} · ${inv.doctorName}`,
      department: inv.departmentName,
      doctor: inv.doctorName,
      subtotal: money(cents(inv.subtotal)),
      discount: money(cents(inv.discountAmount)),
      total: money(cents(inv.total)),
      paid: money(cents(inv.paidAmount)),
      // like the table: a balance only while something is still owed
      balance: unpaid ? money(cents(inv.total) - cents(inv.paidAmount)) : null,
      status: inv.status,
      overdue: unpaid && inv.dueDate !== null && inv.dueDate < this.today,
      issuedAt: inv.issuedAt ? inv.issuedAt.toISOString() : null,
      dueDate: inv.dueDate,
      createdAt: inv.createdAt.toISOString(),
    };
  }
}
