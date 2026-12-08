import { EventEnvelope } from './envelope';
import { AppointmentEventPayloads } from './events/appointment.events';
import { AuthEventPayloads } from './events/auth.events';
import { BillingEventPayloads } from './events/billing.events';
import { ConfigurationsEventPayloads } from './events/configurations.events';
import { ExportEventPayloads } from './events/export.events';
import { FileEventPayloads } from './events/file.events';
import { PatientEventPayloads } from './events/patient.events';
import { RecordEventPayloads } from './events/record.events';
import { StaffEventPayloads } from './events/staff.events';

// Every event of the system → its payload type. Each phase adds the events
// of its service here (PatientEventPayloads & …).
export type EventPayloadMap = AuthEventPayloads &
  ConfigurationsEventPayloads &
  StaffEventPayloads &
  PatientEventPayloads &
  AppointmentEventPayloads &
  RecordEventPayloads &
  BillingEventPayloads &
  FileEventPayloads &
  ExportEventPayloads;

export type EventType = keyof EventPayloadMap;

// A received / published event of a known type
export type DomainEvent<E extends EventType = EventType> = EventEnvelope<
  EventPayloadMap[E],
  E
>;
