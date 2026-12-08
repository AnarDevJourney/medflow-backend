import type { Permission } from '@medflow/common';

// Which service owns each exportable table, the permission needed to read
// it (the same one its list endpoint asks for) and the file name base.
// A new exportable table: an ExportSource in the owning service + one line
// here (+ the service URL in env.validation.ts and docker-compose.yml).
export interface ExportResource {
  serviceName: string;
  label: string; // for "… is unavailable" messages
  urlEnv: string;
  permission: Permission;
  fileBase: string;
}

export const EXPORT_RESOURCES = {
  patients: {
    serviceName: 'patient-service',
    label: 'Patient service',
    urlEnv: 'PATIENT_SERVICE_URL',
    permission: 'patients.read',
    fileBase: 'patients',
  },
  appointments: {
    serviceName: 'appointment-service',
    label: 'Appointment service',
    urlEnv: 'APPOINTMENT_SERVICE_URL',
    permission: 'appointments.read',
    fileBase: 'appointments',
  },
  invoices: {
    serviceName: 'billing-service',
    label: 'Billing service',
    urlEnv: 'BILLING_SERVICE_URL',
    permission: 'invoices.read',
    fileBase: 'invoices',
  },
  prices: {
    serviceName: 'billing-service',
    label: 'Billing service',
    urlEnv: 'BILLING_SERVICE_URL',
    permission: 'prices.read',
    fileBase: 'prices',
  },
  staff: {
    serviceName: 'staff-service',
    label: 'Staff service',
    urlEnv: 'STAFF_SERVICE_URL',
    permission: 'staff.read',
    fileBase: 'staff',
  },
  history: {
    serviceName: 'notification-history-service',
    label: 'History service',
    urlEnv: 'NOTIFICATION_SERVICE_URL',
    permission: 'history.read',
    fileBase: 'action-history',
  },
} as const satisfies Record<string, ExportResource>;

export type ExportResourceKey = keyof typeof EXPORT_RESOURCES;
export const EXPORT_RESOURCE_KEYS = Object.keys(
  EXPORT_RESOURCES,
) as ExportResourceKey[];
