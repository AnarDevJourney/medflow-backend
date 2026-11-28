import { EmailTemplates } from './email-template';

// billing.events → the patient's receipt when an invoice is fully paid
// (DOC 5.6 "invoice.paid → receipt email"), in Azerbaijani like the other
// patient emails. Amounts are formatted here ("12,00 ₼").

const METHOD_AZ: Record<string, string> = {
  CASH: 'nağd',
  CARD: 'kart',
  BANK_TRANSFER: 'bank köçürməsi',
};

const manat = (value: string) => {
  const [whole, cents] = Number(value).toFixed(2).split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')},${cents}\u00a0₼`;
};

export const billingEmails: EmailTemplates = {
  'invoice.paid': (event) => {
    const p = event.payload;
    if (!p.patientEmail) return [];
    const methods = [
      ...new Set(p.payments.map((x) => METHOD_AZ[x.method] ?? x.method)),
    ];
    return [
      {
        to: p.patientEmail,
        template: 'payment-receipt',
        subject: `Ödəniş qəbzi — ${p.invoiceNumber}`,
        data: {
          patientName: p.patientName,
          invoiceNumber: p.invoiceNumber,
          doctorName: p.doctorName,
          departmentName: p.departmentName,
          paidAt: p.paidAt,
          total: manat(p.total),
          discount:
            Number(p.discountAmount) > 0 ? manat(p.discountAmount) : null,
          methods: methods.join(', '),
          lines: p.lines.map((l) => ({
            description: l.description,
            quantity: l.quantity,
            many: l.quantity > 1,
            lineTotal: manat(l.lineTotal),
          })),
        },
      },
    ];
  },
};
