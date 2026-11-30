import type { Permission } from '@medflow/common';
import { FileCategory, FileOwnerType } from './entities/file.entity';

const MB = 1024 * 1024;

export const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type AllowedMime =
  | 'application/pdf'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/heic'
  | 'image/heif'
  | 'image/tiff'
  | typeof DOCX_MIME
  | typeof XLSX_MIME;

// The extensions a name may have for each type (the stored object always
// gets the first one). HEIC / HEIF are one family: phones and browsers mix
// up the two names and extensions.
export const MIME_EXTENSIONS: Record<AllowedMime, readonly string[]> = {
  'application/pdf': ['pdf'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'image/heic': ['heic', 'heif'],
  'image/heif': ['heif', 'heic'],
  'image/tiff': ['tiff', 'tif'],
  [DOCX_MIME]: ['docx'],
  [XLSX_MIME]: ['xlsx'],
};

const DOCUMENT_MIMES: readonly AllowedMime[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/tiff',
  DOCX_MIME,
  XLSX_MIME,
];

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

// Documents and lab reports: PDF, JPEG, PNG, WEBP, HEIC/HEIF, TIFF, DOCX,
// XLSX up to 100 MB (user decisions 2026-11-30; DOC 8.8 said PDF/images,
// 20 MB). Avatars: JPEG, PNG, WEBP only (every browser must show them), 5 MB.
// The category decides the owner type — the client never chooses it.
export const CATEGORY_RULES: Record<FileCategory, CategoryRule> = {
  [FileCategory.PATIENT_DOCUMENT]: {
    ownerType: FileOwnerType.PATIENT,
    mimes: DOCUMENT_MIMES,
    maxBytes: 100 * MB,
    readPermission: 'files.patient_documents',
    uploadPermission: 'files.upload',
  },
  [FileCategory.LAB_RESULT]: {
    ownerType: FileOwnerType.LAB_ORDER,
    mimes: DOCUMENT_MIMES,
    maxBytes: 100 * MB,
    readPermission: 'files.lab_results',
    uploadPermission: 'files.upload',
  },
  [FileCategory.AVATAR]: {
    ownerType: FileOwnerType.USER,
    mimes: ['image/jpeg', 'image/png', 'image/webp'],
    maxBytes: 5 * MB,
    readPermission: null,
    uploadPermission: null,
  },
};

export const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
};

// What the first bytes ("magic numbers") say the file is. The declared
// Content-Type and the extension are only what the browser claims.
export type SniffedType =
  | 'application/pdf'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'heif-family' // HEIC and HEIF share the ISO-BMFF container
  | 'image/tiff'
  | 'zip'; // DOCX and XLSX — told apart from the archive's file list

const HEIF_BRANDS = [
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
];

export function sniffType(head: Buffer): SniffedType | null {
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
  // ....ftyp<brand>
  if (starts([0x66, 0x74, 0x79, 0x70], 4)) {
    const brand = head.subarray(8, 12).toString('latin1');
    if (HEIF_BRANDS.includes(brand)) return 'heif-family';
  }
  // II*\0 (little endian) or MM\0* (big endian)
  if (starts([0x49, 0x49, 0x2a, 0x00]) || starts([0x4d, 0x4d, 0x00, 0x2a]))
    return 'image/tiff';
  if (starts([0x50, 0x4b, 0x03, 0x04])) return 'zip'; // PK\3\4
  return null;
}

// A ZIP is a DOCX when its file list has word/document.xml, an XLSX when it
// has xl/workbook.xml. Office files with macros (vbaProject.bin — a .docm /
// .xlsm renamed) are refused. `bytes` = the archive's end (central
// directory) and start, where the names are.
export function officeKind(
  bytes: Buffer,
): typeof DOCX_MIME | typeof XLSX_MIME | 'macro' | null {
  const has = (name: string) => bytes.includes(Buffer.from(name, 'latin1'));
  if (has('vbaProject.bin')) return 'macro';
  if (has('word/document.xml')) return DOCX_MIME;
  if (has('xl/workbook.xml')) return XLSX_MIME;
  return null;
}

// Does the content match the declared type? ZIP-based types need the
// archive's file list (`zipBytes`), read only when the head says ZIP.
export function contentMatches(
  declared: string,
  sniffed: SniffedType | null,
  zipBytes?: Buffer,
): boolean {
  if (declared === 'image/heic' || declared === 'image/heif')
    return sniffed === 'heif-family';
  if (declared === DOCX_MIME || declared === XLSX_MIME) {
    return (
      sniffed === 'zip' &&
      zipBytes !== undefined &&
      officeKind(zipBytes) === declared
    );
  }
  return sniffed === declared;
}

// Bytes read from the start of the object for the check
export const SNIFF_BYTES = 32;
// Bytes read from each end of a ZIP for its file list
export const ZIP_SCAN_BYTES = 256 * 1024;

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
