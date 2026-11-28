// billing.events — published by billing-service (DOC 5.6): the price list
// (9.1) and invoices (9.2+). Aggregate SERVICE (a catalog entry), id = serviceAggregateId
// (the code is the key; outbox / action_history ids are uuids).

import { createHash } from 'node:crypto';

export const BillingEvents = {
  SERVICE_CREATED: 'service_catalog.created',
  SERVICE_UPDATED: 'service_catalog.updated',
  INVOICE_CREATED: 'invoice.created',
  INVOICE_ISSUED: 'invoice.issued',
  INVOICE_CANCELLED: 'invoice.cancelled',
  PAYMENT_RECEIVED: 'payment.received',
  INVOICE_PAID: 'invoice.paid',
} as const;

export type ServiceCategoryName = 'CONSULTATION' | 'LAB_TEST' | 'OTHER';

// A price-list entry was added or changed. Prices are not clinical data —
// the history may show them (who changed which price, from what to what).
export interface ServiceCatalogPayload {
  code: string;
  name: string;
  category: ServiceCategoryName;
  price: string; // '12.00' (exact decimal)
  currency: 'AZN';
  isActive: boolean;
  // updated only
  previousPrice: string | null;
  changedFields: ('name' | 'nameAz' | 'nameRu' | 'price' | 'isActive')[];
}

export type InvoiceStatusName =
  'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';

// An invoice changed (DOC 6.6). Aggregate INVOICE, key = invoice id.
// Amounts and who it is for — never the services (lab test names are
// clinical; the history is readable by ADMIN).
export interface InvoicePayload {
  invoiceId: string;
  invoiceNumber: string;
  encounterId: string;
  patientId: string;
  patientName: string;
  patientMrn: string;
  status: InvoiceStatusName;
  itemCount: number;
  total: string; // '72.00'
  currency: 'AZN';
  // issued: when it has to be paid (clinic day)
  dueDate: string | null;
  // cancelled: why (the accountant's words — not clinical)
  cancelReason: string | null;
}

export type PaymentMethodName = 'CASH' | 'CARD' | 'BANK_TRANSFER';

// Money was taken for an invoice (desk or accountant)
export interface PaymentPayload extends InvoicePayload {
  paymentId: string;
  amount: string;
  method: PaymentMethodName;
  paidAmount: string; // after this payment
  balance: string;
}

// The invoice is fully paid → the patient's receipt email. Lines and
// payments are for the receipt only (the history template never shows
// the services).
export interface InvoicePaidPayload extends InvoicePayload {
  patientEmail: string | null;
  doctorName: string;
  departmentName: string;
  paidAt: string;
  subtotal: string;
  discountAmount: string;
  lines: {
    description: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
  }[];
  payments: { amount: string; method: PaymentMethodName; paidAt: string }[];
}

export function serviceAggregateId(code: string): string {
  const hash = createHash('sha1').update(`medflow:service:${code}`).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface BillingEventPayloads {
  [BillingEvents.SERVICE_CREATED]: ServiceCatalogPayload;
  [BillingEvents.SERVICE_UPDATED]: ServiceCatalogPayload;
  [BillingEvents.INVOICE_CREATED]: InvoicePayload;
  [BillingEvents.INVOICE_ISSUED]: InvoicePayload;
  [BillingEvents.INVOICE_CANCELLED]: InvoicePayload;
  [BillingEvents.PAYMENT_RECEIVED]: PaymentPayload;
  [BillingEvents.INVOICE_PAID]: InvoicePaidPayload;
}
