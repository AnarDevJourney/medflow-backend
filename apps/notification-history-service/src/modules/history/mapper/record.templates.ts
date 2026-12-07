import { icd10AggregateId } from '@medflow/contracts';
import type {
  DomainEvent,
  EncounterPayload,
  EncounterRefPayload,
  LabOrderPayload,
  RecordEventPayloads,
} from '@medflow/contracts';
import {
  actorName,
  HistoryEntry,
  HistoryEventType,
  HistoryTemplates,
  message,
} from './history-template';

const ENCOUNTER = 'ENCOUNTER';

type RecordEventType = Extract<HistoryEventType, keyof RecordEventPayloads>;

// record.events. Entity = the visit and patientId is set (patient
// timeline). Who, which doctor and department — never the complaint,
// diagnoses, drugs or results (ADMIN reads the history).
export const recordTemplates: HistoryTemplates<RecordEventType> = {
  'encounter.started': (event) =>
    entry(
      event,
      `started the visit of ${who(event.payload)}`,
      'encounter.started',
    ),

  'encounter.closed': (event) => ({
    ...entry(
      event,
      `closed the visit of ${who(event.payload)}`,
      'encounter.closed',
    ),
    metadata: {
      ...metadataOf(event.payload),
      closedAt: event.payload.closedAt,
      labTestCount: event.payload.labTestCodes.length,
    },
  }),

  // Only that it happened — never the values or the diagnosis itself
  'vitals.recorded': (event) => ({
    ...refEntry(
      event,
      `recorded vital signs in the visit of`,
      'vitals.recorded',
    ),
    metadata: {
      ...refMetadata(event.payload),
      recordedAt: event.payload.recordedAt,
    },
  }),

  'diagnosis.added': (event) =>
    refEntry(event, 'added a diagnosis to the visit of', 'diagnosis.added'),

  // The catalogue, not a patient: names the code, never a person's data
  'icd10.updated': (event) => {
    const p = event.payload;
    const key = !p.changedFields.includes('isActive')
      ? 'icd10.updated'
      : p.isActive
        ? 'icd10.activated'
        : 'icd10.deactivated';
    const verb = {
      'icd10.updated': 'updated',
      'icd10.activated': 'activated',
      'icd10.deactivated': 'deactivated',
    }[key];
    return {
      entityType: 'ICD10_CODE',
      entityId: icd10AggregateId(p.code),
      patientId: null,
      summary: `${actorName(event)} ${verb} the diagnosis ${p.code} (${p.title}) in the catalogue`,
      message: message(key, {
        actor: event.actor?.name ?? null,
        code: p.code,
        title: p.title,
      }),
      metadata: { code: p.code, changedFields: p.changedFields },
    };
  },

  // How many lines and whether an allergy warning was overridden (audit)
  // — never the drugs
  'prescription.created': (event) => {
    const p = event.payload;
    const override = p.allergyWarningAcknowledged;
    const base = refEntry(
      event,
      'wrote a prescription in the visit of',
      override ? 'prescription.createdWithWarning' : 'prescription.created',
    );
    return {
      ...base,
      summary: override
        ? `${base.summary}, confirming an allergy warning`
        : base.summary,
      metadata: {
        ...refMetadata(p),
        itemCount: p.itemCount,
        allergyWarningAcknowledged: override,
      },
    };
  },

  'prescription.cancelled': (event) => ({
    ...refEntry(
      event,
      'cancelled a prescription in the visit of',
      'prescription.cancelled',
    ),
    metadata: {
      ...refMetadata(event.payload),
      itemCount: event.payload.itemCount,
    },
  }),

  // Lab orders: which visit and who — never the test or its values
  'lab_order.created': (event) =>
    labEntry(event, 'ordered a lab test in the visit of', 'labOrder.created'),

  'lab_order.sample_collected': (event) =>
    labEntry(event, 'collected a lab sample of', 'labOrder.sampleCollected'),

  'lab_order.completed': (event) => {
    const base = labEntry(
      event,
      'entered a lab result of',
      'labOrder.completed',
    );
    return {
      ...base,
      metadata: { ...base.metadata, completedAt: event.payload.completedAt },
    };
  },

  'lab_order.cancelled': (event) =>
    labEntry(
      event,
      'cancelled a lab order in the visit of',
      'labOrder.cancelled',
    ),

  // Only that the body map changed — never where or what
  'body_finding.recorded': (event) =>
    refEntry(
      event,
      'marked a finding on the body map in the visit of',
      'bodyFinding.recorded',
    ),

  'body_finding.removed': (event) =>
    refEntry(
      event,
      'removed a finding from the body map in the visit of',
      'bodyFinding.removed',
    ),

  'diagnosis.removed': (event) =>
    refEntry(
      event,
      'removed a diagnosis from the visit of',
      'diagnosis.removed',
    ),
};

const who = (p: EncounterRefPayload) => `${p.patientName} (${p.patientMrn})`;

// A lab order event: the visit is the entity, priority in the metadata
function labEntry(
  event: DomainEvent<RecordEventType>,
  text: string,
  key: string,
): HistoryEntry {
  const base = refEntry(event, text, key);
  const p = event.payload as LabOrderPayload;
  return {
    ...base,
    metadata: { ...base.metadata, priority: p.priority },
  };
}

const refMetadata = (p: EncounterRefPayload) => ({
  mrn: p.patientMrn,
  doctorName: p.doctorName,
});

// Events about something inside a visit (vitals, diagnoses)
function refEntry(
  event: DomainEvent<RecordEventType>,
  text: string,
  key: string,
): HistoryEntry {
  const p = event.payload as EncounterRefPayload;
  return {
    entityType: ENCOUNTER,
    entityId: p.encounterId,
    patientId: p.patientId,
    summary: `${actorName(event)} ${text} ${who(p)}`,
    message: message(key, {
      actor: event.actor?.name ?? null,
      name: p.patientName,
      mrn: p.patientMrn,
      doctor: p.doctorName,
    }),
    metadata: refMetadata(p),
  };
}

const metadataOf = (p: EncounterPayload) => ({
  mrn: p.patientMrn,
  doctorName: p.doctorName,
  departmentName: p.departmentName,
  appointmentType: p.appointmentType,
  startedAt: p.startedAt,
});

function entry(
  event: DomainEvent<'encounter.started' | 'encounter.closed'>,
  text: string,
  key: string,
): HistoryEntry {
  const p = event.payload;
  return {
    entityType: ENCOUNTER,
    entityId: p.encounterId,
    patientId: p.patientId,
    summary: `${actorName(event)} ${text}`,
    message: message(key, {
      actor: event.actor?.name ?? null,
      name: p.patientName,
      mrn: p.patientMrn,
      doctor: p.doctorName,
    }),
    metadata: metadataOf(p),
  };
}
