import { Medication } from './entities/medication.entity';

export interface MedicationResponse {
  id: string;
  name: string;
  nameAz: string | null;
  nameRu: string | null;
  brandNames: string[];
  drugClass: string;
  allergyGroups: string[];
  form: string;
  defaultDosage: string | null;
  defaultRoute: string;
  defaultTimesPerDay: number | null;
  defaultDurationDays: number | null;
  isActive: boolean;
}

export const toMedicationResponse = (m: Medication): MedicationResponse => ({
  id: m.id,
  name: m.name,
  nameAz: m.nameAz,
  nameRu: m.nameRu,
  brandNames: m.brandNames,
  drugClass: m.drugClass,
  allergyGroups: m.allergyGroups,
  form: m.form,
  defaultDosage: m.defaultDosage,
  defaultRoute: m.defaultRoute,
  defaultTimesPerDay: m.defaultTimesPerDay,
  defaultDurationDays: m.defaultDurationDays,
  isActive: m.isActive,
});
