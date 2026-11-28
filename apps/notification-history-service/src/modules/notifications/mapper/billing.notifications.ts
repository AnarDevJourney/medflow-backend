import { NotificationTemplates } from './notification-template';

// billing.events → in-app notifications (DOC 5.6): a new DRAFT invoice →
// the accountants (they check and issue it)
export const billingNotifications: NotificationTemplates = {
  'invoice.created': async (event, ctx) => {
    const p = event.payload;
    return (await ctx.accountants()).map((recipientId) => ({
      recipientId,
      type: 'INVOICE_CREATED',
      title: 'New invoice draft',
      message: `${p.invoiceNumber} for ${p.patientName} (${p.patientMrn}): ${p.total} ${p.currency}`,
      entityType: 'INVOICE',
      entityId: p.invoiceId,
      link: `/invoices?open=${p.invoiceId}`,
      params: {
        number: p.invoiceNumber,
        name: p.patientName,
        mrn: p.patientMrn,
        total: p.total,
      },
    }));
  },
};
