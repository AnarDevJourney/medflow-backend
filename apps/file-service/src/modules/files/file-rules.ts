import type { Permission } from '@medflow/common';
import { FileCategory, FileOwnerType } from './entities/file.entity';

const MB = 1024 * 1024;

export type AllowedMime =
  'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';

// The extensions a name may have for each type (the stored object always
// gets the first one)
export const MIME_EXTENSIONS: Record<AllowedMime, readonly string[]> = {
  'application/pdf': ['pdf'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
};

export interface CategoryRule {
  ownerType: FileOwnerType;
  mimes: readonly AllowedMime[];
  maxBytes: number;
  // Needed to see / download a file of this category. null = any signed-in
  // user (avatars are shown next to names everywhere).
  readPermission: Permission | null;
  // Needed to upload (besides readPermission). null = own avatar only.
  uploadPermission: Permission | null;
}

// DOC 8.8: PDF, JPEG, PNG, WEBP; 20 MB; avatars images only, 2 MB.
// The category decides the owner type — the client never chooses it.
export const CATEGORY_RULES: Record<FileCategory, CategoryRule> = {
  [FileCategory.PATIENT_DOCUMENT]: {
    ownerType: FileOwnerType.PATIENT,
    mimes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    maxBytes: 20 * MB,
    readPermission: 'files.patient_documents',
    uploadPermission: 'files.upload',
  },
  [FileCategory.LAB_RESULT]: {
    ownerType: FileOwnerType.LAB_ORDER,
    mimes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    maxBytes: 20 * MB,
    readPermission: 'files.lab_results',
    uploadPermission: 'files.upload',
  },
  [FileCategory.AVATAR]: {
    ownerType: FileOwnerType.USER,
    mimes: ['image/jpeg', 'image/png', 'image/webp'],
    maxBytes: 2 * MB,
    readPermission: null,
    uploadPermission: null,
  },
};

export const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
};

// The real type from the first bytes ("magic numbers") — the declared
// Content-Type and the extension are only what the browser claims.
export function sniffMime(head: Buffer): AllowedMime | null {
  const starts = (bytes: number[], offset = 0) =>
    head.length >= offset + bytes.length &&
    bytes.every((b, i) => head[offset + i] === b);

  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return 'image/png';
  // RIFF....WEBP
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8))
    return 'image/webp';
  return null;
}

// Bytes read from the object for the check
export const SNIFF_BYTES = 16;

// A name safe to store and to put in Content-Disposition: no path parts,
// no control characters, at most 255 characters (extension kept).
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f"]/g, '').trim();
  if (cleaned.length <= 255) return cleaned;
  const ext = extensionOf(cleaned);
  const keep = 255 - (ext ? ext.length + 1 : 0);
  return ext ? `${cleaned.slice(0, keep)}.${ext}` : cleaned.slice(0, 255);
}
