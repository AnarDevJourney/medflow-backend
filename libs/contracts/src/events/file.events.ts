// file.events — published by file-service (phase 10). Aggregate FILE,
// key = file id. Only metadata the audit trail needs: never the file name
// (patients' document names can be clinical: "HIV test.pdf") and never
// the object key or a URL.

export const FileEvents = {
  FILE_UPLOADED: 'file.uploaded',
  FILE_DELETED: 'file.deleted',
} as const;

export type FileCategoryName = 'LAB_RESULT' | 'PATIENT_DOCUMENT' | 'AVATAR';
export type FileOwnerTypeName = 'PATIENT' | 'LAB_ORDER' | 'USER';

export interface FilePayload {
  fileId: string;
  category: FileCategoryName;
  ownerType: FileOwnerTypeName;
  ownerId: string;
  // null for avatars
  patientId: string | null;
  patientName: string | null;
  patientMrn: string | null;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  uploadedByName: string;
}

export interface FileEventPayloads {
  // The upload was verified (object exists, size and type match) → AVAILABLE
  [FileEvents.FILE_UPLOADED]: FilePayload;
  // Soft deleted; the object is removed by the cleanup job after 30 days
  [FileEvents.FILE_DELETED]: FilePayload;
}
