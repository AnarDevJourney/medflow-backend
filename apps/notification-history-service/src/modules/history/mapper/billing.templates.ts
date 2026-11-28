import { serviceAggregateId } from '@medflow/contracts';
import type { BillingEventPayloads } from '@medflow/contracts';
import {
  actorName,
  HistoryEventType,
  HistoryTemplates,
  message,
} from './history-template';

type BillingEventType = Extract<HistoryEventType, keyof BillingEventPayloads>;

// billing.events (phase 9.1: the price list). No patient; prices are not
// clinical, so the summary names the service and the amounts.
export const billingTemplates: HistoryTemplates<BillingEventType> = {
  'service_catalog.created': (event) => {
    const p = event.payload;
    return {
      entityType: 'SERVICE',
      entityId: serviceAggregateId(p.code),
      patientId: null,
      summary: `${actorName(event)} added ${p.code} (${p.name}) to the price list at ${p.price} ${p.currency}`,
      message: message('service.created', {
        actor: event.actor?.name ?? null,
        code: p.code,
        name: p.name,
        price: p.price,
      }),
      metadata: { code: p.code, price: p.price, currency: p.currency },
    };
  },

  'service_catalog.updated': (event) => {
    const p = event.payload;
    const priceOnly = p.changedFields.length === 1 && p.previousPrice !== null;
    const key = !p.changedFields.includes('isActive')
      ? priceOnly
        ? 'service.priceChanged'
        : 'service.updated'
      : p.isActive
        ? 'service.activated'
        : 'service.deactivated';
    const text = {
      'service.priceChanged': `changed the price of ${p.code} (${p.name}) from ${p.previousPrice} to ${p.price} ${p.currency}`,
      'service.updated': `updated ${p.code} (${p.name}) in the price list`,
      'service.activated': `switched ${p.code} (${p.name}) on in the price list`,
      'service.deactivated': `switched ${p.code} (${p.name}) off in the price list`,
    }[key];
    return {
      entityType: 'SERVICE',
      entityId: serviceAggregateId(p.code),
      patientId: null,
      summary: `${actorName(event)} ${text}`,
      message: message(key, {
        actor: event.actor?.name ?? null,
        code: p.code,
        name: p.name,
        price: p.price,
        previousPrice: p.previousPrice,
      }),
      metadata: {
        code: p.code,
        price: p.price,
        previousPrice: p.previousPrice,
        changedFields: p.changedFields,
      },
    };
  },

  // The system made it from a closed visit; on the patient's timeline.
  // The total, never the services (lab tests are clinical).
  'invoice.created': (event) => {
    const p = event.payload;
    return {
      entityType: 'INVOICE',
      entityId: p.invoiceId,
      patientId: p.patientId,
      summary: `Invoice ${p.invoiceNumber} (${p.total} ${p.currency}) was drafted for the visit of ${p.patientName} (${p.patientMrn})`,
      message: message('invoice.created', {
        actor: event.actor?.name ?? null,
        number: p.invoiceNumber,
        total: p.total,
        name: p.patientName,
        mrn: p.patientMrn,
      }),
      metadata: {
        invoiceNumber: p.invoiceNumber,
        mrn: p.patientMrn,
        total: p.total,
        itemCount: p.itemCount,
      },
    };
  },

  'invoice.issued': (event) => {
    const p = event.payload;
    return {
      entityType: 'INVOICE',
      entityId: p.invoiceId,
      patientId: p.patientId,
      summary: `${actorName(event)} issued invoice ${p.invoiceNumber} (${p.total} ${p.currency}) to ${p.patientName} (${p.patientMrn}), due ${p.dueDate}`,
      message: message('invoice.issued', {
        actor: event.actor?.name ?? null,
        number: p.invoiceNumber,
        total: p.total,
        name: p.patientName,
        mrn: p.patientMrn,
        dueDate: p.dueDate,
      }),
      metadata: {
        invoiceNumber: p.invoiceNumber,
        mrn: p.patientMrn,
        total: p.total,
        dueDate: p.dueDate,
      },
    };
  },

  'invoice.cancelled': (event) => {
    const p = event.payload;
    return {
      entityType: 'INVOICE',
      entityId: p.invoiceId,
      patientId: p.patientId,
      summary: `${actorName(event)} cancelled invoice ${p.invoiceNumber} of ${p.patientName} (${p.patientMrn}): ${p.cancelReason}`,
      message: message('invoice.cancelled', {
        actor: event.actor?.name ?? null,
        number: p.invoiceNumber,
        name: p.patientName,
        mrn: p.patientMrn,
        reason: p.cancelReason,
      }),
      metadata: {
        invoiceNumber: p.invoiceNumber,
        mrn: p.patientMrn,
        total: p.total,
        cancelReason: p.cancelReason,
      },
    };
  },

  // Amount and method — the history is not a ledger, the payments table is
  'payment.received': (event) => {
    const p = event.payload;
    return {
      entityType: 'INVOICE',
      entityId: p.invoiceId,
      patientId: p.patientId,
      summary: `${actorName(event)} received ${p.amount} ${p.currency} (${p.method}) for invoice ${p.invoiceNumber} of ${p.patientName} (${p.patientMrn})`,
      message: message('payment.received', {
        actor: event.actor?.name ?? null,
        amount: p.amount,
        method: p.method,
        number: p.invoiceNumber,
        name: p.patientName,
        mrn: p.patientMrn,
      }),
      metadata: {
        invoiceNumber: p.invoiceNumber,
        mrn: p.patientMrn,
        amount: p.amount,
        method: p.method,
        balance: p.balance,
      },
    };
  },

  'invoice.paid': (event) => {
    const p = event.payload;
    return {
      entityType: 'INVOICE',
      entityId: p.invoiceId,
      patientId: p.patientId,
      summary: `Invoice ${p.invoiceNumber} of ${p.patientName} (${p.patientMrn}) is fully paid (${p.total} ${p.currency})`,
      message: message('invoice.paid', {
        actor: event.actor?.name ?? null,
        number: p.invoiceNumber,
        total: p.total,
        name: p.patientName,
        mrn: p.patientMrn,
      }),
      metadata: {
        invoiceNumber: p.invoiceNumber,
        mrn: p.patientMrn,
        total: p.total,
      },
    };
  },
};
