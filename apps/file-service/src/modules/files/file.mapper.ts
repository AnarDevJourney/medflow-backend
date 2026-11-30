import type { FilePayload } from '@medflow/contracts';
import { FileRecord, FileStatus } from './entities/file.entity';

// What the API shows. Never the bucket or object key: the browser reaches
// bytes only through a short-lived presigned URL.
export interface FileResponse {
  id: string;
  category: FileRecord['category'];
  ownerType: FileRecord['ownerType'];
  ownerId: string;
  patientId: string | null;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  description: string | null;
  status: FileRecord['status'];
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: string | null;
  createdAt: string;
  // the current user may delete it (uploader or files.delete_any)
  canDelete: boolean;
}

export const toFileResponse = (
  f: FileRecord,
  canDelete: boolean,
): FileResponse => ({
  id: f.id,
  category: f.category,
  ownerType: f.ownerType,
  ownerId: f.ownerId,
  patientId: f.patientId,
  originalName: f.originalName,
  mimeType: f.mimeType,
  sizeBytes: f.sizeBytes,
  description: f.description,
  status: f.status,
  uploadedBy: f.uploadedBy,
  uploadedByName: f.uploadedByName,
  uploadedAt: f.uploadedAt?.toISOString() ?? null,
  createdAt: f.createdAt.toISOString(),
  canDelete,
});

// Internal API (other services check a file id they were given)
export interface InternalFileResponse {
  id: string;
  category: FileRecord['category'];
  ownerType: FileRecord['ownerType'];
  ownerId: string;
  patientId: string | null;
  mimeType: string;
  sizeBytes: number;
  status: FileRecord['status'];
  deleted: boolean;
  // AVAILABLE and not deleted — the only state another service may link
  usable: boolean;
}

export const toInternalFile = (f: FileRecord): InternalFileResponse => ({
  id: f.id,
  category: f.category,
  ownerType: f.ownerType,
  ownerId: f.ownerId,
  patientId: f.patientId,
  mimeType: f.mimeType,
  sizeBytes: f.sizeBytes,
  status: f.status,
  deleted: f.deletedAt !== null,
  usable: f.status === FileStatus.AVAILABLE && f.deletedAt === null,
});

export const toFilePayload = (f: FileRecord): FilePayload => ({
  fileId: f.id,
  category: f.category,
  ownerType: f.ownerType,
  ownerId: f.ownerId,
  patientId: f.patientId,
  patientName: f.patientName,
  patientMrn: f.patientMrn,
  mimeType: f.mimeType,
  sizeBytes: f.sizeBytes,
  uploadedBy: f.uploadedBy,
  uploadedByName: f.uploadedByName,
});
