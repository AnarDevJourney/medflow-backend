import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { PassThrough } from 'node:stream';
import { DataSource, EntityManager } from 'typeorm';
import { randomUUID } from 'node:crypto';
import {
  AppException,
  ErrorCode,
  type ExportActorDto,
  type InternalExportRequestDto,
} from '@medflow/common';
import { ExportEvents, type ExportPayload } from '@medflow/contracts';
import { OutboxService } from '@medflow/kafka';
import {
  attachment,
  ExportStorageService,
  StorageUploadError,
} from '../storage/export-storage.service';
import {
  ExportJob,
  ExportStatus,
  type StoredRequest,
} from './entities/export-job.entity';
import { runExportPipeline } from './export-pipeline';
import { EXPORT_RESOURCES, type ExportResourceKey } from './export-resources';
import { toEventActor } from './export.mapper';
import { SourceClient } from './source.client';
import { CONTENT_TYPES, type ExportFormat } from './writers/file-writers';
import type { ExportLocale } from './writers/format';
import { SourceInterruptedError } from './writers/ndjson';

const AGGREGATE = 'EXPORT';
// How often a running job writes its progress (and notices a cancel)
const PROGRESS_EVERY_MS = 1000;

export interface ExportSpec {
  resource: ExportResourceKey;
  format: ExportFormat;
  locale: ExportLocale;
  scope: 'selected' | 'page' | 'all';
  request: StoredRequest;
  actor: ExportActorDto;
  fileName: string;
}

// Why a background export failed — the frontend shows a sentence per code
export type ExportErrorCode =
  | 'SOURCE_UNAVAILABLE'
  | 'SOURCE_INTERRUPTED'
  | 'INVALID_FILTERS'
  | 'EXPORT_TOO_LARGE'
  | 'STORAGE_ERROR'
  | 'INTERNAL';

// Builds export files: straight into an HTTP response (sync) or into MinIO
// (background job). Same pipeline both ways; see export-pipeline.ts.
@Injectable()
export class ExportRunner {
  private readonly logger = new Logger(ExportRunner.name);
  readonly maxRows: number;
  private readonly ttlHours: number;

  constructor(
    config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly sources: SourceClient,
    private readonly storage: ExportStorageService,
    private readonly outbox: OutboxService,
  ) {
    this.maxRows = Number(config.getOrThrow('EXPORT_MAX_ROWS'));
    this.ttlHours = Number(config.getOrThrow('EXPORT_FILE_TTL_HOURS'));
  }

  sourceBody(
    spec: Pick<ExportSpec, 'scope' | 'request' | 'actor' | 'locale'>,
  ): InternalExportRequestDto {
    return {
      query: spec.request.query,
      scope: spec.scope,
      ids: spec.request.ids,
      page: spec.request.page,
      limit: spec.request.limit,
      maxRows: this.maxRows,
      actor: spec.actor,
      locale: spec.locale,
    };
  }

  // Sync: the file goes to the browser while it is being made. Headers go
  // out only once the owning service has started answering, so an error
  // before that is a normal JSON error; a failure half-way cuts the
  // download (the browser reports it) and nothing is recorded.
  async streamToResponse(
    spec: ExportSpec,
    expectedRows: number,
    res: Response,
  ) {
    const abort = new AbortController();
    res.once('close', () => {
      if (!res.writableFinished) abort.abort(new Error('client closed'));
    });
    const source = await this.sources.rows(
      spec.resource,
      this.sourceBody(spec),
      abort.signal,
    );

    res.status(HttpStatus.OK);
    res.setHeader('Content-Type', CONTENT_TYPES[spec.format]);
    res.setHeader('Content-Disposition', attachment(spec.fileName));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Export-Mode', 'sync');
    res.setHeader('X-Export-Rows', String(expectedRows));
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Disposition, X-Export-Mode, X-Export-Rows',
    );

    try {
      const result = await runExportPipeline({
        source,
        format: spec.format,
        locale: spec.locale,
        columns: spec.request.columns,
        sheetName: spec.request.sheetName,
        destination: res,
      });
      // Audit: who took which data out (no row: nothing is stored)
      const id = randomUUID();
      await this.dataSource.transaction((em) =>
        this.outbox.add(em, {
          eventType: ExportEvents.EXPORT_COMPLETED,
          aggregateType: AGGREGATE,
          aggregateId: id,
          actor: toEventActor(spec.actor),
          payload: {
            ...this.payload(spec, id, 'SYNC', result.rows),
            sizeBytes: result.bytes,
            expiresAt: null,
          },
        }),
      );
    } catch (error) {
      if (!abort.signal.aborted) {
        this.logger.error(
          `Sync export of ${spec.resource} failed: ${(error as Error).message}`,
        );
      }
      res.destroy();
    }
  }

  // Background job (BullMQ worker). Never throws: the outcome is the row.
  async runJob(exportId: string): Promise<void> {
    const repo = this.dataSource.getRepository(ExportJob);
    // Claim it: PENDING (or PROCESSING when BullMQ re-runs a job whose
    // worker died) → PROCESSING. A cancelled one is skipped.
    const claimed = (await repo
      .createQueryBuilder()
      .update()
      .set({
        status: ExportStatus.PROCESSING,
        startedAt: () => 'now()',
        processedRows: 0,
        attempts: () => 'attempts + 1',
        errorCode: null,
        errorMessage: null,
      })
      .where('id = :id AND status IN (:...active)', {
        id: exportId,
        active: [ExportStatus.PENDING, ExportStatus.PROCESSING],
      })
      .returning('*')
      .execute()) as { raw: unknown[] };
    if (claimed.raw.length === 0) return;
    const job = await repo.findOneByOrFail({ id: exportId });
    const spec: ExportSpec = {
      resource: job.resource as ExportResourceKey,
      format: job.format,
      locale: job.locale,
      scope: job.scope,
      request: job.request,
      actor: job.actor,
      fileName: job.fileName,
    };
    const key = `exports/${job.userId}/${job.id}/${job.fileName}`;
    const abort = new AbortController();
    let rows = 0;
    let cancelled = false;
    let timer: NodeJS.Timeout | undefined;

    try {
      // The data may have changed since the request: count again
      const { count } = await this.sources.count(
        spec.resource,
        this.sourceBody(spec),
      );
      if (count > this.maxRows) {
        throw new AppException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          ErrorCode.BUSINESS_RULE,
          `The export now has ${count} rows; the limit is ${this.maxRows}`,
          { reason: 'EXPORT_TOO_LARGE', limit: this.maxRows, count },
        );
      }
      await repo.update({ id: job.id }, { totalRows: count });

      timer = setInterval(() => {
        void this.saveProgress(job.id, rows).then((status) => {
          if (status === ExportStatus.CANCELLED && !cancelled) {
            cancelled = true;
            abort.abort(new Error('cancelled'));
          }
        });
      }, PROGRESS_EVERY_MS);

      const source = await this.sources.rows(
        spec.resource,
        this.sourceBody(spec),
        abort.signal,
      );
      const body = new PassThrough();
      // MinIO failing first stops the rows too; the body failing first
      // (source cut, cancel) makes upload() reject with the body's error
      const upload = this.storage
        .upload(key, body, CONTENT_TYPES[spec.format])
        .catch((error: Error) => {
          if (error instanceof StorageUploadError) body.destroy(error);
          throw error;
        });
      const [made, uploaded] = await Promise.allSettled([
        runExportPipeline({
          source,
          format: spec.format,
          locale: spec.locale,
          columns: spec.request.columns,
          sheetName: spec.request.sheetName,
          destination: body,
          onProgress: (n) => (rows = n),
        }),
        upload,
      ]);
      // The pipeline's error says best what went wrong (it carries a
      // StorageUploadError when MinIO was first)
      if (made.status === 'rejected') throw made.reason;
      if (uploaded.status === 'rejected') throw uploaded.reason;
      clearInterval(timer);

      const expiresAt = new Date(Date.now() + this.ttlHours * 3600_000);
      const done = await this.dataSource.transaction(async (em) => {
        const result = await em
          .createQueryBuilder()
          .update(ExportJob)
          .set({
            status: ExportStatus.READY,
            processedRows: made.value.rows,
            totalRows: made.value.rows,
            objectKey: key,
            sizeBytes: made.value.bytes,
            finishedAt: () => 'now()',
            expiresAt,
          })
          .where('id = :id AND status = :processing', {
            id: job.id,
            processing: ExportStatus.PROCESSING,
          })
          .execute();
        if (!result.affected) return false; // cancelled at the last moment
        await this.completedEvent(
          em,
          spec,
          job.id,
          made.value.rows,
          made.value.bytes,
          expiresAt,
        );
        return true;
      });
      if (!done) await this.storage.discard(key);
    } catch (error) {
      clearInterval(timer);
      await this.storage.discard(key).catch(() => {});
      if (cancelled) return; // the row already says CANCELLED
      const code = errorCodeOf(error);
      const message = (error as Error).message ?? String(error);
      this.logger.error(
        `Export ${job.id} (${spec.resource}) failed [${code}]: ${message}`,
      );
      await this.dataSource.transaction(async (em) => {
        const result = await em
          .createQueryBuilder()
          .update(ExportJob)
          .set({
            status: ExportStatus.FAILED,
            processedRows: rows,
            errorCode: code,
            errorMessage: message.slice(0, 500),
            finishedAt: () => 'now()',
          })
          .where('id = :id AND status = :processing', {
            id: job.id,
            processing: ExportStatus.PROCESSING,
          })
          .execute();
        if (!result.affected) return;
        await this.outbox.add(em, {
          eventType: ExportEvents.EXPORT_FAILED,
          aggregateType: AGGREGATE,
          aggregateId: job.id,
          actor: toEventActor(spec.actor),
          payload: {
            ...this.payload(spec, job.id, 'JOB', rows),
            errorCode: code,
          },
        });
      });
    }
  }

  // Progress write; answers the row's status (CANCELLED → stop)
  private async saveProgress(
    id: string,
    rows: number,
  ): Promise<ExportStatus | null> {
    try {
      const [result] = (await this.dataSource.query(
        // only while running: a late tick must not overwrite the final count
        `UPDATE export_jobs SET processed_rows = $2, updated_at = now()
          WHERE id = $1 AND status = 'PROCESSING' RETURNING status`,
        [id, rows],
      )) as [{ status: ExportStatus }[], number];
      // no row = not PROCESSING any more (cancelled, or already finished)
      if (result.length > 0) return result[0].status;
      const [row] = (await this.dataSource.query(
        `SELECT status FROM export_jobs WHERE id = $1`,
        [id],
      )) as { status: ExportStatus }[];
      return row?.status ?? null;
    } catch (error) {
      this.logger.warn(
        `Progress of ${id} not saved: ${(error as Error).message}`,
      );
      return null;
    }
  }

  private completedEvent(
    em: EntityManager,
    spec: ExportSpec,
    id: string,
    rows: number,
    bytes: number,
    expiresAt: Date,
  ) {
    return this.outbox.add(em, {
      eventType: ExportEvents.EXPORT_COMPLETED,
      aggregateType: AGGREGATE,
      aggregateId: id,
      actor: toEventActor(spec.actor),
      payload: {
        ...this.payload(spec, id, 'JOB', rows),
        sizeBytes: bytes,
        expiresAt: expiresAt.toISOString(),
      },
    });
  }

  private payload(
    spec: ExportSpec,
    id: string,
    mode: 'SYNC' | 'JOB',
    rows: number,
  ): ExportPayload {
    return {
      exportId: id,
      resource: spec.resource,
      format: spec.format,
      mode,
      scope: spec.scope,
      rows,
      columns: spec.request.columns.length,
      fileName: spec.fileName,
      requestedBy: spec.actor.id,
      requestedByName: spec.actor.name,
    };
  }

  resourceOf(key: ExportResourceKey) {
    return EXPORT_RESOURCES[key];
  }
}

function errorCodeOf(error: unknown): ExportErrorCode {
  if (error instanceof StorageUploadError) return 'STORAGE_ERROR';
  if (error instanceof SourceInterruptedError) return 'SOURCE_INTERRUPTED';
  if (error instanceof AppException) {
    const status = error.getStatus();
    const body = error.getResponse() as { details?: { reason?: string } };
    if (body.details?.reason === 'EXPORT_TOO_LARGE') return 'EXPORT_TOO_LARGE';
    if (status === 400) return 'INVALID_FILTERS';
    if (status === 503) return 'SOURCE_UNAVAILABLE';
  }
  const message = (error as Error)?.message ?? '';
  // fetch() failing mid-stream (the owning service went away)
  if (/terminated|ECONNRESET|socket|other side closed/i.test(message)) {
    return 'SOURCE_INTERRUPTED';
  }
  return 'INTERNAL';
}
