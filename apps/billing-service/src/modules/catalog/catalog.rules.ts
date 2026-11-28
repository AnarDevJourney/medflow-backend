import { ServiceCategory } from './entities/service-catalog-item.entity';

// 'CONSULT-CARD', 'LAB-HBA1C', 'ECG', 'IV-DRIP'
export const SERVICE_CODE = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;

// Automatic billing (phase 9.2) falls back to these when a department or
// visit type has no own price — they can never be switched off
export const FALLBACK_CODES = [
  'CONSULT-DEFAULT',
  'FOLLOWUP-DEFAULT',
  'CHECKUP-DEFAULT',
];

// The category follows the code (DATABASE.md §8 conventions): the visit
// codes are consultations, LAB-<test> are lab tests, the rest is other
export function categoryOf(code: string): ServiceCategory {
  if (code.startsWith('LAB-')) return ServiceCategory.LAB_TEST;
  if (/^(CONSULT|FOLLOWUP|CHECKUP)-/.test(code))
    return ServiceCategory.CONSULTATION;
  return ServiceCategory.OTHER;
}
