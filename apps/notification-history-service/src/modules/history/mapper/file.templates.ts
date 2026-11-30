import type { FileEventPayloads, FilePayload } from '@medflow/contracts';
import type { DomainEvent } from '@medflow/contracts';
import {
  actorName,
  HistoryEntry,
  HistoryEventType,
  HistoryTemplates,
  message,
} from './history-template';

type FileEventType = Extract<HistoryEventType, keyof FileEventPayloads>;

// file.events (phase 10). Never the file name — patients' document names
// can be clinical; the category, type and size are enough for the audit.
const KIND = {
  PATIENT_DOCUMENT: 'a document',
  LAB_RESULT: 'a lab result file',
  AVATAR: 'a profile photo',
} as const;

function entry(
  event: DomainEvent<FileEventType>,
  verb: 'uploaded' | 'deleted',
): HistoryEntry {
  const p: FilePayload = event.payload;
  const avatar = p.category === 'AVATAR';
  const key = avatar
    ? `file.avatar.${verb}`
    : `file.${p.category === 'LAB_RESULT' ? 'labResult' : 'document'}.${verb}`;
  const forWhom = avatar ? '' : ` for ${p.patientName} (${p.patientMrn})`;
  return {
    entityType: 'FILE',
    entityId: p.fileId,
    patientId: p.patientId,
    summary: `${actorName(event)} ${verb} ${KIND[p.category]}${forWhom}`,
    message: message(key, {
      actor: event.actor?.name ?? null,
      name: p.patientName,
      mrn: p.patientMrn,
    }),
    metadata: {
      category: p.category,
      mimeType: p.mimeType,
      sizeBytes: p.sizeBytes,
      ...(p.patientMrn ? { mrn: p.patientMrn } : {}),
    },
  };
}

export const fileTemplates: HistoryTemplates<FileEventType> = {
  'file.uploaded': (event) => entry(event, 'uploaded'),
  'file.deleted': (event) => entry(event, 'deleted'),
};
