import { EntityManager, In } from 'typeorm';
import { ServiceCatalogItem } from '../catalog/entities/service-catalog-item.entity';
import { Invoice, InvoiceStatus } from './entities/invoice.entity';
import { InvoiceItem } from './entities/invoice-item.entity';
import { Payment } from './entities/payment.entity';

const money = (v: string | number) => Number(v).toFixed(2);
const clinicToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' }).format(
    new Date(),
  );

export interface InvoiceItemResponse {
  id: string;
  serviceCode: string;
  // the name as invoiced (English) + today's local names of the service
  description: string;
  nameAz: string | null;
  nameRu: string | null;
  category: string | null;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
}

export interface PaymentResponse {
  id: string;
  amount: string;
  method: string;
  reference: string | null;
  receivedByName: string;
  paidAt: string;
}

export interface InvoiceResponse {
  id: string;
  invoiceNumber: string;
  encounterId: string;
  appointmentId: string;
  patientId: string;
  patientName: string;
  patientMrn: string;
  patientEmail: string | null;
  doctorName: string;
  departmentName: string;
  status: string;
  subtotal: string;
  discountAmount: string;
  total: string;
  paidAmount: string;
  balance: string;
  // issued / partly paid and past its due date (clinic day)
  isOverdue: boolean;
  currency: string;
  issuedAt: string | null;
  dueDate: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  items: InvoiceItemResponse[];
  // oldest first
  payments: PaymentResponse[];
}

// Invoices with their lines (in the order added) and local service names
export async function toInvoiceResponses(
  em: EntityManager,
  invoices: Invoice[],
): Promise<InvoiceResponse[]> {
  if (invoices.length === 0) return [];
  const items = await em.find(InvoiceItem, {
    where: { invoiceId: In(invoices.map((i) => i.id)) },
    order: { createdAt: 'ASC', id: 'ASC' },
  });
  const payments = await em.find(Payment, {
    where: { invoiceId: In(invoices.map((i) => i.id)) },
    order: { paidAt: 'ASC', id: 'ASC' },
  });
  const codes = [...new Set(items.map((i) => i.serviceCode))];
  const services = codes.length
    ? await em.findBy(ServiceCatalogItem, { code: In(codes) })
    : [];
  const byCode = new Map(services.map((s) => [s.code, s]));
  const today = clinicToday();
  return invoices.map((inv) => ({
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    encounterId: inv.encounterId,
    appointmentId: inv.appointmentId,
    patientId: inv.patientId,
    patientName: inv.patientName,
    patientMrn: inv.patientMrn,
    patientEmail: inv.patientEmail,
    doctorName: inv.doctorName,
    departmentName: inv.departmentName,
    status: inv.status,
    subtotal: money(inv.subtotal),
    discountAmount: money(inv.discountAmount),
    total: money(inv.total),
    paidAmount: money(inv.paidAmount),
    balance: money(Number(inv.total) - Number(inv.paidAmount)),
    isOverdue:
      (inv.status === InvoiceStatus.ISSUED ||
        inv.status === InvoiceStatus.PARTIALLY_PAID) &&
      inv.dueDate !== null &&
      inv.dueDate < today,
    currency: inv.currency,
    issuedAt: inv.issuedAt?.toISOString() ?? null,
    dueDate: inv.dueDate,
    cancelledAt: inv.cancelledAt?.toISOString() ?? null,
    cancelReason: inv.cancelReason,
    createdAt: inv.createdAt.toISOString(),
    updatedAt: inv.updatedAt.toISOString(),
    items: items
      .filter((i) => i.invoiceId === inv.id)
      .map((i) => {
        const s = byCode.get(i.serviceCode);
        return {
          id: i.id,
          serviceCode: i.serviceCode,
          description: i.description,
          nameAz: s?.nameAz ?? null,
          nameRu: s?.nameRu ?? null,
          category: s?.category ?? null,
          quantity: i.quantity,
          unitPrice: money(i.unitPrice),
          lineTotal: money(i.lineTotal),
        };
      }),
    payments: payments
      .filter((p) => p.invoiceId === inv.id)
      .map((p) => ({
        id: p.id,
        amount: money(p.amount),
        method: p.method,
        reference: p.reference,
        receivedByName: p.receivedByName,
        paidAt: p.paidAt.toISOString(),
      })),
  }));
}
