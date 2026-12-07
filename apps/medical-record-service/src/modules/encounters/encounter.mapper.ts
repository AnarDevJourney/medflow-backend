import type { AppointmentTypeName, EncounterPayload } from '@medflow/contracts';
import type { LabOrderResponse } from '../lab/lab.mapper';
import { BodyFinding } from './entities/body-finding.entity';
import { Diagnosis } from './entities/diagnosis.entity';
import { Encounter } from './entities/encounter.entity';
import { PrescriptionItem } from './entities/prescription-item.entity';
import { Prescription } from './entities/prescription.entity';
import { VitalSigns } from './entities/vital-signs.entity';

export interface EncounterResponse {
  id: string;
  appointmentId: string;
  patientId: string;
  patientName: string;
  patientMrn: string;
  doctorId: string;
  doctorName: string;
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  appointmentType: string;
  status: string;
  chiefComplaint: string | null;
  examinationNotes: string | null;
  treatmentPlan: string | null;
  followUpInDays: number | null;
  startedAt: string;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const toEncounterResponse = (row: Encounter): EncounterResponse => ({
  id: row.id,
  appointmentId: row.appointmentId,
  patientId: row.patientId,
  patientName: row.patientName,
  patientMrn: row.patientMrn,
  doctorId: row.doctorId,
  doctorName: row.doctorName,
  departmentId: row.departmentId,
  departmentName: row.departmentName,
  departmentCode: row.departmentCode,
  appointmentType: row.appointmentType,
  status: row.status,
  chiefComplaint: row.chiefComplaint,
  examinationNotes: row.examinationNotes,
  treatmentPlan: row.treatmentPlan,
  followUpInDays: row.followUpInDays,
  startedAt: row.startedAt.toISOString(),
  closedAt: row.closedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export const toEncounterPayload = (row: Encounter): EncounterPayload => ({
  encounterId: row.id,
  appointmentId: row.appointmentId,
  patientId: row.patientId,
  patientName: row.patientName,
  patientMrn: row.patientMrn,
  doctorId: row.doctorId,
  doctorName: row.doctorName,
  departmentId: row.departmentId,
  departmentName: row.departmentName,
  departmentCode: row.departmentCode,
  appointmentType: row.appointmentType as AppointmentTypeName,
  startedAt: row.startedAt.toISOString(),
});

export interface VitalsResponse {
  id: string;
  temperatureC: number | null;
  systolicBp: number | null;
  diastolicBp: number | null;
  heartRate: number | null;
  respiratoryRate: number | null;
  oxygenSaturation: number | null;
  weightKg: number | null;
  heightCm: number | null;
  bmi: number | null;
  recordedBy: string;
  recordedByName: string;
  recordedAt: string;
}

export const toVitalsResponse = (row: VitalSigns): VitalsResponse => ({
  id: row.id,
  temperatureC: row.temperatureC,
  systolicBp: row.systolicBp,
  diastolicBp: row.diastolicBp,
  heartRate: row.heartRate,
  respiratoryRate: row.respiratoryRate,
  oxygenSaturation: row.oxygenSaturation,
  weightKg: row.weightKg,
  heightCm: row.heightCm,
  bmi: row.bmi,
  recordedBy: row.recordedBy,
  recordedByName: row.recordedByName,
  recordedAt: row.recordedAt.toISOString(),
});

export interface Icd10Titles {
  titleEn: string;
  titleAz: string | null;
  titleRu: string | null;
  chapterNo: number | null;
}

export interface DiagnosisResponse {
  id: string;
  // null = uncoded (free text)
  icd10Code: string | null;
  // the ICD-10 names as listed (description may be refined by the doctor)
  icd10TitleEn: string | null;
  icd10TitleAz: string | null;
  icd10TitleRu: string | null;
  // the ICD-10 chapter (I–XXII as 1–22): the organ model falls back to it
  icd10ChapterNo: number | null;
  description: string;
  type: string;
  notes: string | null;
  createdAt: string;
}

export const toDiagnosisResponse = (
  row: Diagnosis,
  icd: Icd10Titles | undefined,
): DiagnosisResponse => ({
  id: row.id,
  icd10Code: row.icd10Code,
  icd10TitleEn: icd?.titleEn ?? null,
  icd10TitleAz: icd?.titleAz ?? null,
  icd10TitleRu: icd?.titleRu ?? null,
  icd10ChapterNo: icd?.chapterNo ?? null,
  description: row.description,
  type: row.type,
  notes: row.notes,
  createdAt: row.createdAt.toISOString(),
});

// The catalogue's local names of a line's drug (the UI shows them)
export interface MedicationNames {
  nameAz: string | null;
  nameRu: string | null;
  drugClass: string;
}

export interface PrescriptionItemResponse {
  id: string;
  // null = typed by hand
  medicationId: string | null;
  medicationName: string;
  medicationNameAz: string | null;
  medicationNameRu: string | null;
  drugClass: string | null;
  form: string | null;
  dosage: string;
  frequency: string;
  route: string;
  durationDays: number;
  instructions: string | null;
}

export interface PrescriptionResponse {
  id: string;
  status: string;
  notes: string | null;
  allergyWarningAcknowledged: boolean;
  doctorId: string;
  doctorName: string;
  createdAt: string;
  cancelledAt: string | null;
  items: PrescriptionItemResponse[];
}

export const toPrescriptionResponse = (
  row: Prescription,
  items: PrescriptionItem[],
  names: Map<string, MedicationNames>,
): PrescriptionResponse => ({
  id: row.id,
  status: row.status,
  notes: row.notes,
  allergyWarningAcknowledged: row.allergyWarningAcknowledged,
  doctorId: row.doctorId,
  doctorName: row.doctorName,
  createdAt: row.createdAt.toISOString(),
  cancelledAt: row.cancelledAt?.toISOString() ?? null,
  items: items.map((i) => {
    const n = i.medicationId ? names.get(i.medicationId) : undefined;
    return {
      id: i.id,
      medicationId: i.medicationId,
      medicationName: i.medicationName,
      medicationNameAz: n?.nameAz ?? null,
      medicationNameRu: n?.nameRu ?? null,
      drugClass: n?.drugClass ?? null,
      form: i.form,
      dosage: i.dosage,
      frequency: i.frequency,
      route: i.route,
      durationDays: i.durationDays,
      instructions: i.instructions,
    };
  }),
});

// GET /encounters/:id and every write in a visit: the visit with its
// measurements (newest first), diagnoses (primary first) and
// prescriptions and lab orders (newest first, cancelled ones too)
export interface EncounterDetailResponse extends EncounterResponse {
  vitals: VitalsResponse[];
  // marks on the body map, in the order added
  bodyFindings: BodyFindingResponse[];
  diagnoses: DiagnosisResponse[];
  prescriptions: PrescriptionResponse[];
  // newest first, cancelled ones too
  labOrders: LabOrderResponse[];
}

// A mark on the body map (3D phase). point = where on the 3D model; null
// when it was marked on the 2D diagram.
export interface BodyFindingResponse {
  id: string;
  region: string;
  side: string;
  surface: string;
  findingType: string;
  severity: string;
  painScore: number | null;
  note: string | null;
  point: { x: number; y: number; z: number } | null;
  createdAt: string;
  updatedAt: string;
}

export const toBodyFindingResponse = (
  row: BodyFinding,
): BodyFindingResponse => ({
  id: row.id,
  region: row.region,
  side: row.side,
  surface: row.surface,
  findingType: row.findingType,
  severity: row.severity,
  painScore: row.painScore,
  note: row.note,
  point:
    row.pointX === null || row.pointY === null || row.pointZ === null
      ? null
      : { x: Number(row.pointX), y: Number(row.pointY), z: Number(row.pointZ) },
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});
