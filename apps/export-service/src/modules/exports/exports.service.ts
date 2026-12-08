import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Response } from 'express';
import { In, Repository } from 'typeorm';
import {
  AppException,
  type CurrentUserData,
  ErrorCode,
  EXPORT_MAX_IDS,
  type Paginated,
  paginated,
  skipOf,
} from '@medflow/common';
import { ExportStorageService } from '../storage/export-storage.service';
import { CreateExportDto, ListExportsQueryDto } from './dto/create-export.dto';
import {
  ACTIVE_STATUSES,
  ExportJob,
  ExportStatus,
  type StoredColumn,
} from './entities/export-job.entity';
import { ExportQueueService } from './export-queue.service';
import { EXPORT_RESOURCES } from './export-resources';
import { ExportRunner, type ExportSpec } from './export-runner.service';
import {
  exportFileName,
  type ExportJobResponse,
  sheetNameOf,
  toActor,
  toExportResponse,
} from './export.mapper';
import { SourceClient } from './source.client';
import { CONTENT_TYPES } from './writers/file-writers';

const MAX_LABELS = 200;
const MAX_LABEL_LENGTH = 200;

const notFound = () =>
  new AppException(
    HttpStatus.NOT_FOUND,
    ErrorCode.NOT_FOUND,
    'Export not found',
  );

const rule = (message: string, details: Record<string, unknown>) =>
  new AppException(
    HttpStatus.UNPROCESSABLE_ENTITY,
    ErrorCode.BUSINESS_RULE,
    message,
    details,
  );

@Injectable()
export class ExportsService {
  private readonly syncMaxRows: number;
  private readonly maxActive: number;
  private readonly downloadTtl: number;
  private readonly ttlHours: number;

  constructor(
    config: ConfigService,
    @InjectRepository(ExportJob) private readonly jobs: Repository<ExportJob>,
    private readonly sources: SourceClient,
    private readonly runner: ExportRunner,
    private readonly queue: ExportQueueService,
    private readonly storage: ExportStorageService,
  ) {
    this.syncMaxRows = Number(config.getOrThrow('EXPORT_SYNC_MAX_ROWS'));
    this.maxActive = Number(config.getOrThrow('EXPORT_MAX_ACTIVE_PER_USER'));
    this.downloadTtl = Number(
      config.getOrThrow('EXPORT_DOWNLOAD_URL_TTL_SECONDS'),
    );
    this.ttlHours = Number(config.getOrThrow('EXPORT_FILE_TTL_HOURS'));
  }

  // POST /exports. Hybrid: up to EXPORT_SYNC_MAX_ROWS rows the file is
  // streamed in this very response (200 + the file); above it a background
  // job is created (202 + the job). Above EXPORT_MAX_ROWS: 422 with the
  // limit and the count, so the user knows how far to narrow the filters.
  async create(
    dto: CreateExportDto,
    user: CurrentUserData,
    res: Response,
  ): Promise<void> {
    const resource = EXPORT_RESOURCES[dto.resource];
    // The table's own read permission — an export is never more than the
    // user can see on screen
    if (!user.permissions.includes(resource.permission)) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.FORBIDDEN,
        `Missing permission: ${resource.permission}`,
      );
    }
    assertColumns(dto);

    const actor = toActor(user);
    const spec: ExportSpec = {
      resource: dto.resource,
      format: dto.format,
      locale: dto.locale,
      scope: dto.scope,
      actor,
      fileName: exportFileName(resource.fileBase, dto.format),
      request: {
        query: dto.query,
        ...(dto.scope === 'selected' ? { ids: [...new Set(dto.ids)] } : {}),
        ...(dto.scope === 'page' ? { page: dto.page, limit: dto.limit } : {}),
        columns: [],
        sheetName: sheetNameOf(dto.sheetName, resource.fileBase),
      },
    };

    const counted = await this.sources.count(
      dto.resource,
      this.runner.sourceBody(spec),
    );
    spec.request.columns = resolveColumns(dto, counted.columns);
    if (counted.count === 0) {
      throw rule(
        'Nothing to export: the table has no rows with these filters',
        {
          reason: 'EXPORT_EMPTY',
        },
      );
    }
    if (counted.count > this.runner.maxRows) {
      throw rule(
        `The limit is ${this.runner.maxRows} rows, this export has ${counted.count} — narrow the filters`,
        {
          reason: 'EXPORT_TOO_LARGE',
          limit: this.runner.maxRows,
          count: counted.count,
        },
      );
    }

    if (counted.count <= this.syncMaxRows) {
      await this.runner.streamToResponse(spec, counted.count, res);
      return;
    }

    const active = await this.jobs.count({
      where: { userId: user.id, status: In(ACTIVE_STATUSES) },
    });
    if (active >= this.maxActive) {
      throw rule(
        `You already have ${active} exports in progress; wait for one to finish or cancel it`,
        { reason: 'TOO_MANY_EXPORTS', limit: this.maxActive },
      );
    }
    const job = await this.jobs.save(
      this.jobs.create({
        userId: user.id,
        resource: spec.resource,
        format: spec.format,
        locale: spec.locale,
        scope: spec.scope,
        request: spec.request,
        actor,
        totalRows: counted.count,
        fileName: spec.fileName,
      }),
    );
    await this.queue.enqueue(job);
    res.status(HttpStatus.ACCEPTED);
    res.setHeader('X-Export-Mode', 'job');
    res.json({ success: true, data: toExportResponse(job) });
  }

  limits() {
    return {
      syncMaxRows: this.syncMaxRows,
      maxRows: this.runner.maxRows,
      maxSelectedIds: EXPORT_MAX_IDS,
      maxActivePerUser: this.maxActive,
      fileTtlHours: this.ttlHours,
    };
  }

  // The user's own exports, newest first
  async list(
    query: ListExportsQueryDto,
    user: CurrentUserData,
  ): Promise<Paginated<ExportJobResponse>> {
    const [items, total] = await this.jobs.findAndCount({
      where: { userId: user.id },
      order: { createdAt: 'DESC', id: 'ASC' },
      skip: skipOf(query),
      take: query.limit,
    });
    return paginated(items.map(toExportResponse), total, query);
  }

  async findOne(id: string, user: CurrentUserData): Promise<ExportJobResponse> {
    return toExportResponse(await this.own(id, user));
  }

  // PENDING / PROCESSING → CANCELLED. A running job notices within a
  // second, stops reading and removes what it uploaded.
  async cancel(id: string, user: CurrentUserData): Promise<ExportJobResponse> {
    const job = await this.own(id, user);
    const result = await this.jobs
      .createQueryBuilder()
      .update()
      .set({ status: ExportStatus.CANCELLED, finishedAt: () => 'now()' })
      .where('id = :id AND status IN (:...active)', {
        id,
        active: ACTIVE_STATUSES,
      })
      .execute();
    if (!result.affected) throw invalidStatus(job.status, 'cancelled');
    await this.queue.dequeue(job);
    return this.findOne(id, user);
  }

  // FAILED / CANCELLED / EXPIRED → PENDING again with the same request
  // (the data is read anew: the file shows the table as it is now)
  async retry(id: string, user: CurrentUserData): Promise<ExportJobResponse> {
    const job = await this.own(id, user);
    const retriable = [
      ExportStatus.FAILED,
      ExportStatus.CANCELLED,
      ExportStatus.EXPIRED,
    ];
    if (!retriable.includes(job.status))
      throw invalidStatus(job.status, 'retried');
    const active = await this.jobs.count({
      where: { userId: user.id, status: In(ACTIVE_STATUSES) },
    });
    if (active >= this.maxActive) {
      throw rule(`You already have ${active} exports in progress`, {
        reason: 'TOO_MANY_EXPORTS',
        limit: this.maxActive,
      });
    }
    const result = await this.jobs
      .createQueryBuilder()
      .update()
      .set({
        status: ExportStatus.PENDING,
        processedRows: 0,
        errorCode: null,
        errorMessage: null,
        startedAt: null,
        finishedAt: null,
        expiresAt: null,
        objectKey: null,
        sizeBytes: null,
        createdAt: () => 'now()',
      })
      .where('id = :id AND status IN (:...retriable)', { id, retriable })
      .execute();
    if (!result.affected) throw invalidStatus(job.status, 'retried');
    await this.queue.enqueue(job);
    return this.findOne(id, user);
  }

  // A short-lived presigned link to the file (attachment, with its name)
  async download(
    id: string,
    user: CurrentUserData,
  ): Promise<{ url: string; fileName: string }> {
    const job = await this.own(id, user);
    if (job.status !== ExportStatus.READY || !job.objectKey) {
      throw invalidStatus(job.status, 'downloaded');
    }
    if (job.expiresAt && job.expiresAt.getTime() <= Date.now()) {
      throw invalidStatus(ExportStatus.EXPIRED, 'downloaded');
    }
    const url = await this.storage.presignedGet(
      job.objectKey,
      this.downloadTtl,
      job.fileName,
      CONTENT_TYPES[job.format],
    );
    return { url, fileName: job.fileName };
  }

  private async own(id: string, user: CurrentUserData): Promise<ExportJob> {
    const job = await this.jobs.findOneBy({ id });
    // Someone else's export is "not found", not "forbidden"
    if (!job || job.userId !== user.id) throw notFound();
    return job;
  }
}

const invalidStatus = (status: ExportStatus, action: string) =>
  new AppException(
    HttpStatus.CONFLICT,
    ErrorCode.INVALID_STATUS,
    `This export is ${status.toLowerCase()} and cannot be ${action}`,
    { status },
  );

// Unique keys; labels are short strings
function assertColumns(dto: CreateExportDto) {
  const seen = new Set<string>();
  dto.columns.forEach((column, index) => {
    const field = (name: string) => `columns.${index}.${name}`;
    const bad = (name: string, message: string) =>
      new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Validation failed',
        [{ field: field(name), errors: [message] }],
      );
    if (seen.has(column.key)) throw bad('key', 'column keys must be unique');
    seen.add(column.key);
    if (!column.labels) return;
    const entries = Object.entries(column.labels);
    if (entries.length > MAX_LABELS)
      throw bad('labels', `at most ${MAX_LABELS} labels`);
    for (const [value, label] of entries) {
      if (
        typeof label !== 'string' ||
        label.length > MAX_LABEL_LENGTH ||
        value.length > 100
      ) {
        throw bad('labels', 'labels must be short strings');
      }
    }
  });
}

// The requested columns with the type the owning service declares;
// a key the table does not offer is a 400 on that column
function resolveColumns(
  dto: CreateExportDto,
  offered: { key: string; type: StoredColumn['type'] }[],
): StoredColumn[] {
  const types = new Map(offered.map((c) => [c.key, c.type]));
  return dto.columns.map((column, index) => {
    const type = types.get(column.key);
    if (!type) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Validation failed',
        [
          {
            field: `columns.${index}.key`,
            errors: [`unknown column "${column.key}"`],
          },
        ],
      );
    }
    return {
      key: column.key,
      header: column.header.trim(),
      type,
      ...(column.labels ? { labels: column.labels } : {}),
    };
  });
}
