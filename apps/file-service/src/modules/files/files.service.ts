import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { Brackets, DataSource, EntityManager } from 'typeorm';
import {
  AppException,
  ErrorCode,
  likePattern,
  paginated,
  parseSort,
  skipOf,
} from '@medflow/common';
import type { CurrentUserData, Paginated, Permission } from '@medflow/common';
import { FileEvents } from '@medflow/contracts';
import { OutboxService } from '@medflow/kafka';
import { OwnersClient } from '../../clients/owners.client';
import { StorageService } from '../storage/storage.service';
import type { PresignedPost } from '../storage/storage.service';
import { CreateUploadDto, FileQueryDto, UpdateFileDto } from './dto/file.dto';
import {
  FileCategory,
  FileOwnerType,
  FileRecord,
  FileStatus,
} from './entities/file.entity';
import {
  AllowedMime,
  CATEGORY_RULES,
  cleanFileName,
  extensionOf,
  MIME_EXTENSIONS,
  contentMatches,
  SNIFF_BYTES,
  sniffType,
  ZIP_SCAN_BYTES,
} from './file-rules';
import { FileResponse, toFilePayload, toFileResponse } from './file.mapper';

const AGGREGATE = 'FILE';
const SORT_FIELDS = ['createdAt', 'originalName', 'sizeBytes'] as const;

export interface UploadTicket {
  file: FileResponse;
  upload: PresignedPost & { maxBytes: number };
}

export interface DownloadUrl {
  url: string;
  expiresAt: string;
  fileName: string;
  mimeType: string;
}

type FailureReason = 'SIZE_MISMATCH' | 'TYPE_MISMATCH';

const can = (actor: CurrentUserData, permission: Permission | null) =>
  permission === null || actor.permissions.includes(permission);

const notFound = () =>
  new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'File not found');

const forbidden = (permission: Permission) =>
  new AppException(
    HttpStatus.FORBIDDEN,
    ErrorCode.FORBIDDEN,
    `Missing permission: ${permission}`,
  );

const invalid = (field: string, error: string, extra: object = {}) =>
  new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, error, [
    { field, errors: [error], ...extra },
  ]);

// Files (phase 10, user's design): bytes go browser → MinIO directly with
// a presigned POST; file-service only decides and records.
//   1. POST /files            checks permission, owner, type, size → PENDING
//                             row + presigned POST (exact key, type, size)
//   2. browser → MinIO        multipart form through the Nginx proxy
//   3. POST /files/:id/complete  object exists? size, Content-Type and the
//                             magic bytes match? → AVAILABLE + file.uploaded
//                             (else FAILED, object removed)
//   4. GET /files/:id/download-url  permission + AVAILABLE + not deleted →
//                             presigned GET, a minute long
// PENDING / FAILED leftovers are swept by FileJobsService.
@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);
  private readonly uploadTtl: number;
  private readonly downloadTtl: number;

  constructor(
    config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly owners: OwnersClient,
    private readonly outbox: OutboxService,
  ) {
    this.uploadTtl = Number(config.getOrThrow('FILE_UPLOAD_URL_TTL_SECONDS'));
    this.downloadTtl = Number(
      config.getOrThrow('FILE_DOWNLOAD_URL_TTL_SECONDS'),
    );
  }

  // ─── Upload ────────────────────────────────────────────────────────────

  async createUpload(
    dto: CreateUploadDto,
    actor: CurrentUserData,
  ): Promise<UploadTicket> {
    const rule = CATEGORY_RULES[dto.category];

    // Permission first: who may upload what
    if (dto.category === FileCategory.AVATAR) {
      if (dto.ownerId !== actor.id) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ErrorCode.FORBIDDEN,
          'You can only change your own photo',
        );
      }
    } else {
      for (const p of [rule.uploadPermission, rule.readPermission]) {
        if (p && !can(actor, p)) throw forbidden(p);
      }
    }

    // Type, name and size
    const mime = dto.mimeType as AllowedMime;
    if (!rule.mimes.includes(mime)) {
      throw invalid('mimeType', `This file type is not allowed here`, {
        allowed: rule.mimes,
      });
    }
    const fileName = cleanFileName(dto.fileName);
    const ext = extensionOf(fileName);
    if (!fileName || !MIME_EXTENSIONS[mime].includes(ext)) {
      throw invalid(
        'fileName',
        `The file name must end with .${MIME_EXTENSIONS[mime].join(' or .')}`,
      );
    }
    if (dto.sizeBytes > rule.maxBytes) {
      throw invalid(
        'sizeBytes',
        `The file is larger than ${rule.maxBytes / 1024 / 1024} MB`,
        { maxBytes: rule.maxBytes },
      );
    }

    // Owner: must exist; the patient comes from the owner, never the client
    const owner = await this.resolveOwner(dto.category, dto.ownerId);

    const id = randomUUID();
    const objectKey = this.objectKey(
      dto.category,
      owner.patientId,
      dto.ownerId,
      id,
      mime,
    );
    const upload = await this.storage.presignedPost(
      objectKey,
      mime,
      dto.sizeBytes,
      this.uploadTtl,
    );

    const row = await this.dataSource.getRepository(FileRecord).save(
      this.dataSource.getRepository(FileRecord).create({
        id,
        bucket: this.storage.bucket,
        objectKey,
        originalName: fileName,
        mimeType: mime,
        sizeBytes: dto.sizeBytes,
        category: dto.category,
        ownerType: rule.ownerType,
        ownerId: dto.ownerId,
        patientId: owner.patientId,
        patientName: owner.patientName,
        patientMrn: owner.patientMrn,
        description: dto.description || null,
        status: FileStatus.PENDING,
        uploadedBy: actor.id,
        uploadedByName: actor.name,
      }),
    );
    return {
      file: toFileResponse(row, true),
      upload: { ...upload, maxBytes: rule.maxBytes },
    };
  }

  // After the browser's POST to MinIO succeeded. Only the uploader; calling
  // it again on an AVAILABLE file just returns it.
  async complete(id: string, actor: CurrentUserData): Promise<FileResponse> {
    const outcome = await this.dataSource.transaction(async (em) => {
      const row = await em.findOne(FileRecord, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row || row.deletedAt || row.uploadedBy !== actor.id) {
        throw notFound();
      }
      if (row.status === FileStatus.AVAILABLE) return { row };
      if (row.status === FileStatus.FAILED) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_STATUS,
          'This upload failed the check — upload the file again',
          { status: row.status, reason: row.failureReason },
        );
      }

      const info = await this.storage.stat(row.objectKey);
      if (!info) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.CONFLICT,
          'The file has not reached the storage yet',
          { reason: 'UPLOAD_MISSING' },
        );
      }
      let failure: FailureReason | null = null;
      if (info.size !== row.sizeBytes) failure = 'SIZE_MISMATCH';
      else {
        const head = await this.storage.readRange(
          row.objectKey,
          0,
          SNIFF_BYTES,
        );
        const sniffed = sniffType(head);
        // DOCX / XLSX: the file list sits in the central directory at the end
        let zipBytes: Buffer | undefined;
        if (sniffed === 'zip') {
          const tailFrom = Math.max(0, info.size - ZIP_SCAN_BYTES);
          zipBytes = Buffer.concat([
            await this.storage.readRange(
              row.objectKey,
              tailFrom,
              info.size - tailFrom,
            ),
            tailFrom > 0
              ? await this.storage.readRange(
                  row.objectKey,
                  0,
                  Math.min(ZIP_SCAN_BYTES, tailFrom),
                )
              : Buffer.alloc(0),
          ]);
        }
        if (
          info.contentType !== row.mimeType ||
          !contentMatches(row.mimeType, sniffed, zipBytes)
        ) {
          failure = 'TYPE_MISMATCH';
        }
      }

      if (failure) {
        await this.storage.remove(row.objectKey);
        row.status = FileStatus.FAILED;
        row.failureReason = failure;
        await em.save(row);
        return { row, failure };
      }

      row.status = FileStatus.AVAILABLE;
      row.uploadedAt = new Date();
      const saved = await em.save(row);
      await this.outbox.add(em, {
        eventType: FileEvents.FILE_UPLOADED,
        aggregateType: AGGREGATE,
        aggregateId: saved.id,
        actor,
        payload: toFilePayload(saved),
      });
      return { row: saved };
    });

    if (outcome.failure) {
      this.logger.warn(
        `Upload ${id} rejected (${outcome.failure}) for ${actor.id}`,
      );
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ErrorCode.BUSINESS_RULE,
        outcome.failure === 'TYPE_MISMATCH'
          ? 'The file content does not match its type'
          : 'The uploaded file size does not match',
        { reason: outcome.failure },
      );
    }
    return toFileResponse(outcome.row, true);
  }

  // ─── Read ──────────────────────────────────────────────────────────────

  async list(
    query: FileQueryDto,
    actor: CurrentUserData,
  ): Promise<Paginated<FileResponse>> {
    const byOwner =
      query.ownerType !== undefined && query.ownerId !== undefined;
    if (!byOwner && !query.patientId) {
      throw invalid('ownerId', 'Give ownerType + ownerId or patientId');
    }
    // A patient / lab order listing never mixes in avatars, a user listing
    // holds only avatars
    const forUser = byOwner && query.ownerType === FileOwnerType.USER;
    const readable = this.readableCategories(actor, forUser, query.category);

    const qb = this.dataSource
      .getRepository(FileRecord)
      .createQueryBuilder('f')
      .where('f.status = :status', { status: FileStatus.AVAILABLE })
      .andWhere('f.deletedAt IS NULL')
      .andWhere('f.category IN (:...readable)', { readable });
    if (byOwner) {
      qb.andWhere('f.ownerType = :ownerType AND f.ownerId = :ownerId', {
        ownerType: query.ownerType,
        ownerId: query.ownerId,
      });
    }
    if (query.patientId) {
      qb.andWhere('f.patientId = :patientId', { patientId: query.patientId });
    }
    if (query.search) {
      const pattern = likePattern(query.search);
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('f.originalName ILIKE :pattern', { pattern })
            .orWhere('f.description ILIKE :pattern', { pattern }),
        ),
      );
    }
    const [field, dir] = Object.entries(
      parseSort(query.sort, SORT_FIELDS, { createdAt: 'DESC' }),
    )[0];
    qb.orderBy(`f.${field}`, dir)
      .addOrderBy('f.id', 'DESC')
      .skip(skipOf(query))
      .take(query.limit);

    const [rows, total] = await qb.getManyAndCount();
    return paginated(
      rows.map((r) => toFileResponse(r, this.canDelete(r, actor))),
      total,
      query,
    );
  }

  async findOne(id: string, actor: CurrentUserData): Promise<FileResponse> {
    const row = await this.readable(id, actor);
    return toFileResponse(row, this.canDelete(row, actor));
  }

  // Permission + exists + AVAILABLE + not deleted → a presigned GET
  async downloadUrl(
    id: string,
    inline: boolean,
    actor: CurrentUserData,
  ): Promise<DownloadUrl> {
    const row = await this.readable(id, actor);
    const url = await this.storage.presignedGet(
      row.objectKey,
      this.downloadTtl,
      {
        fileName: row.originalName,
        mimeType: row.mimeType,
        inline,
      },
    );
    return {
      url,
      expiresAt: new Date(Date.now() + this.downloadTtl * 1000).toISOString(),
      fileName: row.originalName,
      mimeType: row.mimeType,
    };
  }

  // ─── Change ────────────────────────────────────────────────────────────

  async update(
    id: string,
    dto: UpdateFileDto,
    actor: CurrentUserData,
  ): Promise<FileResponse> {
    const repo = this.dataSource.getRepository(FileRecord);
    const row = await this.readable(id, actor);
    if (row.uploadedBy !== actor.id) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.FORBIDDEN,
        'Only the person who uploaded the file can edit it',
      );
    }
    if (dto.description !== undefined) {
      row.description = dto.description || null;
      await repo.save(row);
    }
    return toFileResponse(row, this.canDelete(row, actor));
  }

  // PENDING / FAILED (own): the upload is abandoned → row and object go.
  // AVAILABLE: soft delete (uploader or files.delete_any) + file.deleted;
  // the object stays FILE_PURGE_AFTER_DAYS, then the job removes it.
  async remove(id: string, actor: CurrentUserData): Promise<void> {
    const removeKey = await this.dataSource.transaction(async (em) => {
      const row = await em.findOne(FileRecord, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row || row.deletedAt) throw notFound();

      if (row.status !== FileStatus.AVAILABLE) {
        if (row.uploadedBy !== actor.id) throw notFound();
        await em.delete(FileRecord, { id: row.id });
        return row.objectKey;
      }

      // files.delete_any (admin) may remove any file, even one of a
      // category it cannot open — e.g. a lab file uploaded to the wrong order
      if (!can(actor, 'files.delete_any')) this.assertReadable(row, actor);
      if (!this.canDelete(row, actor)) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          ErrorCode.FORBIDDEN,
          'Only the person who uploaded the file or an admin can delete it',
        );
      }
      row.deletedAt = new Date();
      row.deletedBy = actor.id;
      row.deletedByName = actor.name;
      const saved = await em.save(row);
      await this.publishDeleted(em, saved, actor);
      return null;
    });
    if (removeKey) {
      // after the commit; a failure leaves an orphan object, logged only
      await this.storage
        .remove(removeKey)
        .catch((error: Error) =>
          this.logger.warn(`Object ${removeKey} not removed: ${error.message}`),
        );
    }
  }

  // ─── Helpers ───────────────────────────────────────────────────────────

  private async publishDeleted(
    em: EntityManager,
    row: FileRecord,
    actor: CurrentUserData,
  ) {
    await this.outbox.add(em, {
      eventType: FileEvents.FILE_DELETED,
      aggregateType: AGGREGATE,
      aggregateId: row.id,
      actor,
      payload: toFilePayload(row),
    });
  }

  // A file the user may see: AVAILABLE, not deleted, category permission.
  // Anything else is "not found" — no hint that it exists.
  private async readable(id: string, actor: CurrentUserData) {
    const row = await this.dataSource
      .getRepository(FileRecord)
      .findOne({ where: { id } });
    if (!row || row.deletedAt || row.status !== FileStatus.AVAILABLE) {
      throw notFound();
    }
    this.assertReadable(row, actor);
    return row;
  }

  private assertReadable(row: FileRecord, actor: CurrentUserData) {
    const permission = CATEGORY_RULES[row.category].readPermission;
    if (!can(actor, permission)) throw forbidden(permission!);
  }

  private canDelete(row: FileRecord, actor: CurrentUserData): boolean {
    if (can(actor, 'files.delete_any')) return true;
    if (row.category === FileCategory.AVATAR) return row.ownerId === actor.id;
    return row.uploadedBy === actor.id;
  }

  // Categories this user may list, narrowed to one when asked for
  private readableCategories(
    actor: CurrentUserData,
    forUser: boolean,
    only?: FileCategory,
  ): FileCategory[] {
    const scope = (Object.keys(CATEGORY_RULES) as FileCategory[]).filter(
      (c) => (c === FileCategory.AVATAR) === forUser,
    );
    if (only) {
      if (!scope.includes(only)) {
        throw invalid(
          'category',
          'This category does not belong to that owner',
        );
      }
      const permission = CATEGORY_RULES[only].readPermission;
      if (!can(actor, permission)) throw forbidden(permission!);
      return [only];
    }
    const readable = scope.filter((c) =>
      can(actor, CATEGORY_RULES[c].readPermission),
    );
    if (readable.length === 0) {
      throw forbidden(CATEGORY_RULES[scope[0]].readPermission!);
    }
    return readable;
  }

  private async resolveOwner(
    category: FileCategory,
    ownerId: string,
  ): Promise<{
    patientId: string | null;
    patientName: string | null;
    patientMrn: string | null;
  }> {
    if (category === FileCategory.AVATAR) {
      return { patientId: null, patientName: null, patientMrn: null };
    }
    if (category === FileCategory.PATIENT_DOCUMENT) {
      const p = await this.owners.patientSummary(ownerId);
      if (!p) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ErrorCode.NOT_FOUND,
          'Patient not found',
        );
      }
      if (!p.isActive) {
        throw new AppException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          ErrorCode.BUSINESS_RULE,
          'The patient is deactivated',
          { reason: 'PATIENT_INACTIVE' },
        );
      }
      return {
        patientId: p.id,
        patientName: `${p.firstName} ${p.lastName}`,
        patientMrn: p.mrn,
      };
    }
    const order = await this.owners.labOrder(ownerId);
    if (!order) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.NOT_FOUND,
        'Lab order not found',
      );
    }
    if (order.status === 'CANCELLED') {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ErrorCode.BUSINESS_RULE,
        'The lab order is cancelled',
        { reason: 'LAB_ORDER_CANCELLED' },
      );
    }
    return {
      patientId: order.patientId,
      patientName: order.patientName,
      patientMrn: order.patientMrn,
    };
  }

  // patients/<patientId>/documents/2026/11/<fileId>.pdf
  // patients/<patientId>/lab-results/2026/11/<fileId>.pdf
  // avatars/<userId>/<fileId>.webp
  // The key never contains the user's file name.
  private objectKey(
    category: FileCategory,
    patientId: string | null,
    ownerId: string,
    id: string,
    mime: AllowedMime,
  ): string {
    const ext = MIME_EXTENSIONS[mime][0];
    if (category === FileCategory.AVATAR)
      return `avatars/${ownerId}/${id}.${ext}`;
    const now = new Date();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const folder =
      category === FileCategory.LAB_RESULT ? 'lab-results' : 'documents';
    return `patients/${patientId}/${folder}/${now.getUTCFullYear()}/${month}/${id}.${ext}`;
  }
}
