import type { DomainEvent, EventType } from '@medflow/contracts';

// One in-app notification an event produces (DOC 5.6 "in-app to …")
export interface NotificationDraft {
  recipientId: string;
  type: string; // 'SESSION_REVOKED', 'APPOINTMENT_CHECKED_IN', …
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  link?: string; // frontend route
  isUrgent?: boolean;
  // Data for the translated text (frontend notificationTypes.<TYPE>)
  params?: Record<string, string | null>;
}

// Recipients a payload cannot name (all nurses of a department) come from
// staff-service through this
export interface NotificationContext {
  nursesOf: (departmentId: string) => Promise<string[]>;
  accountants: () => Promise<string[]>;
}

// Only the events that notify someone have a template; every other event
// produces no notification. Recipients come from the payload or the context.
export type NotificationTemplates = {
  [K in EventType]?: (
    event: DomainEvent<K>,
    ctx: NotificationContext,
  ) => NotificationDraft[] | Promise<NotificationDraft[]>;
};
