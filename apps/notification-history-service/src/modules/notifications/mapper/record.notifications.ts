import type { DomainEvent, LabOrderPayload } from '@medflow/contracts';
import {
  NotificationDraft,
  NotificationTemplates,
} from './notification-template';

// record.events → in-app notifications (DOC 5.6):
// - lab_order.created → the nurses of the ordering department (urgent for
//   an URGENT order); they open it on the lab queue
// - lab_order.completed → the ordering doctor (urgent when abnormal); the
//   result may come after the visit is closed
// Nobody is told about their own action. Test names, never values.

const paramsOf = (p: LabOrderPayload) => ({
  name: p.patientName,
  mrn: p.patientMrn,
  doctor: p.doctorName,
  test: p.testName,
  testCode: p.testCode,
  priority: p.priority,
});

const forEach = (
  event: DomainEvent,
  recipients: string[],
  draft: Omit<NotificationDraft, 'recipientId'>,
): NotificationDraft[] =>
  recipients
    .filter((id) => id !== event.actor?.id)
    .map((recipientId) => ({ recipientId, ...draft }));

export const recordNotifications: NotificationTemplates = {
  'lab_order.created': async (event, ctx) => {
    const p = event.payload;
    const urgent = p.priority === 'URGENT';
    return forEach(event, await ctx.nursesOf(p.departmentId), {
      type: 'LAB_ORDER_CREATED',
      title: urgent ? 'Urgent lab order' : 'New lab order',
      message: `${p.testName} for ${p.patientName} (${p.patientMrn}), ordered by ${p.doctorName}`,
      entityType: 'LAB_ORDER',
      entityId: p.labOrderId,
      link: `/lab-queue?open=${p.labOrderId}`,
      isUrgent: urgent,
      params: paramsOf(p),
    });
  },

  'lab_order.completed': (event) => {
    const p = event.payload;
    return forEach(event, [p.doctorId], {
      type: 'LAB_RESULT_READY',
      title: p.isAbnormal ? 'Abnormal lab result' : 'Lab result ready',
      message: `${p.testName} of ${p.patientName} (${p.patientMrn}) is ready${p.isAbnormal ? ' — outside the normal range' : ''}`,
      entityType: 'LAB_ORDER',
      entityId: p.labOrderId,
      link: `/encounters/${p.encounterId}`,
      isUrgent: p.isAbnormal,
      params: { ...paramsOf(p), abnormal: p.isAbnormal ? 'true' : null },
    });
  },
};
