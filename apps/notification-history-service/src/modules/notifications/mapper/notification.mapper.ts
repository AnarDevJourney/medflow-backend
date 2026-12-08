import { Injectable, Logger } from '@nestjs/common';
import { Role } from '@medflow/common';
import type { DomainEvent, EventEnvelope } from '@medflow/contracts';
import { Notification } from '../entities/notification.entity';
import { appointmentNotifications } from './appointment.notifications';
import { StaffClient } from '../../../clients/staff.client';
import { authNotifications } from './auth.notifications';
import { billingNotifications } from './billing.notifications';
import { exportNotifications } from './export.notifications';
import {
  NotificationContext,
  NotificationDraft,
  NotificationTemplates,
} from './notification-template';
import { recordNotifications } from './record.notifications';

export type NewNotification = Omit<
  Notification,
  'id' | 'isRead' | 'readAt' | 'createdAt'
>;

// Every event that notifies someone → its template. Each phase spreads the
// templates of its service in here (appointmentNotifications, …).
const TEMPLATES: NotificationTemplates = {
  ...authNotifications,
  ...appointmentNotifications,
  ...recordNotifications,
  ...billingNotifications,
  ...exportNotifications,
};

// (eventType, envelope) → notification rows, one per recipient (DOC 6.7)
@Injectable()
export class NotificationMapper {
  private readonly logger = new Logger(NotificationMapper.name);
  private readonly ctx: NotificationContext;

  constructor(staff: StaffClient) {
    this.ctx = {
      // staff-service down: the order still reaches the live lab queue, so
      // the event is not held back for the notification
      nursesOf: (departmentId) =>
        staff.userIds(Role.NURSE, departmentId).catch((error: Error) => {
          this.logger.warn(
            `Nurses of ${departmentId} unknown: ${error.message}`,
          );
          return [];
        }),
      accountants: () =>
        staff.userIds(Role.ACCOUNTANT).catch((error: Error) => {
          this.logger.warn(`Accountants unknown: ${error.message}`);
          return [];
        }),
    };
  }

  // [] = the event notifies nobody
  async map(event: EventEnvelope): Promise<NewNotification[]> {
    const template = TEMPLATES[
      event.eventType as keyof NotificationTemplates
    ] as
      | ((
          event: DomainEvent,
          ctx: NotificationContext,
        ) => NotificationDraft[] | Promise<NotificationDraft[]>)
      | undefined;
    if (!template) return [];

    // One row per recipient, even if a template lists someone twice
    const drafts = new Map<string, NotificationDraft>();
    for (const draft of await template(event as DomainEvent, this.ctx)) {
      drafts.set(draft.recipientId, draft);
    }
    return [...drafts.values()].map((draft) => ({
      eventId: event.eventId,
      recipientId: draft.recipientId,
      type: draft.type,
      title: clip(draft.title, 150),
      message: clip(draft.message, 500),
      entityType: draft.entityType ?? null,
      entityId: draft.entityId ?? null,
      link: draft.link ?? null,
      isUrgent: draft.isUrgent ?? false,
      params: draft.params ?? {},
    }));
  }
}

// Titles and messages are built from names — never let a long one break
// the insert
function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
