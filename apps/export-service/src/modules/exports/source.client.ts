import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Readable, Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import {
  AppException,
  ErrorCode,
  type ExportCountResult,
  HEADERS,
  type InternalExportRequestDto,
  requestContext,
} from '@medflow/common';
import { EXPORT_RESOURCES, type ExportResourceKey } from './export-resources';
import { SourceInterruptedError } from './writers/ndjson';

// A count over a fuzzy search on a big table can take a moment
const COUNT_TIMEOUT_MS = 15_000;
// Until the first byte of the rows; afterwards the stream has no deadline
// (a cancel aborts it)
const ROWS_START_TIMEOUT_MS = 30_000;
// No byte from the owning service for this long (while we are ready to
// read) = it is gone. A container that dies does not always close the
// connection, so without this the export would hang forever.
const ROWS_IDLE_TIMEOUT_MS = 30_000;
const IDLE_CHECK_MS = 5_000;

// Passes bytes through and fails with SourceInterruptedError when the
// source goes quiet. Time spent waiting for a slow reader downstream
// (MinIO, the browser) is not "quiet": our buffer is full then.
class IdleWatch extends Transform {
  private last = Date.now();
  private readonly timer: NodeJS.Timeout;

  constructor(idleMs: number) {
    super();
    this.timer = setInterval(() => {
      if (this.readableLength >= this.readableHighWaterMark) {
        this.last = Date.now();
      } else if (Date.now() - this.last > idleMs) {
        this.destroy(new SourceInterruptedError());
      }
    }, IDLE_CHECK_MS).unref();
    this.once('close', () => clearInterval(this.timer));
  }

  _transform(
    chunk: Buffer,
    _encoding: BufferEncoding,
    done: TransformCallback,
  ) {
    this.last = Date.now();
    done(null, chunk);
  }
}

interface ErrorBody {
  error?: { code?: string; message?: string; details?: unknown };
}

// Calls the internal export API of the service that owns a table
// (InternalExportController in libs/common). export-service never reads
// another service's database.
@Injectable()
export class SourceClient {
  private readonly logger = new Logger(SourceClient.name);
  private readonly key: string;

  constructor(private readonly config: ConfigService) {
    this.key = config.getOrThrow<string>('INTERNAL_API_KEY');
  }

  // How many rows the export will have + the columns the table offers.
  // A filter the list endpoint rejects comes back as the same 400.
  async count(
    resource: ExportResourceKey,
    body: InternalExportRequestDto,
  ): Promise<ExportCountResult> {
    const res = await this.post(
      resource,
      'count',
      body,
      AbortSignal.timeout(COUNT_TIMEOUT_MS),
    );
    if (!res.ok) await this.fail(resource, res);
    const json = (await res.json()) as { data: ExportCountResult };
    return json.data;
  }

  // The rows as an NDJSON byte stream. `signal` aborts it (cancel).
  async rows(
    resource: ExportResourceKey,
    body: InternalExportRequestDto,
    signal: AbortSignal,
  ): Promise<Readable> {
    // fetch keeps its signal for the whole body, so the start deadline is
    // a timer cleared once the answer begins — not AbortSignal.timeout
    const start = new AbortController();
    const timer = setTimeout(
      () => start.abort(new DOMException('No answer in time', 'TimeoutError')),
      ROWS_START_TIMEOUT_MS,
    );
    let res: Response;
    try {
      res = await this.post(
        resource,
        'rows',
        body,
        AbortSignal.any([signal, start.signal]),
      );
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok || !res.body) await this.fail(resource, res);
    // The start timeout must not cut a long stream: from here only the
    // caller's signal and the idle watch apply
    const stream = Readable.fromWeb(res.body as WebReadableStream<Uint8Array>);
    const watched = new IdleWatch(ROWS_IDLE_TIMEOUT_MS);
    pipeline(stream, watched).catch(() => {}); // errors travel via destroy
    signal.addEventListener(
      'abort',
      () => watched.destroy(new Error('aborted')),
      {
        once: true,
      },
    );
    return watched;
  }

  private async post(
    resource: ExportResourceKey,
    action: 'count' | 'rows',
    body: InternalExportRequestDto,
    signal: AbortSignal,
  ): Promise<Response> {
    const target = EXPORT_RESOURCES[resource];
    const baseUrl = this.config.getOrThrow<string>(target.urlEnv);
    const requestId = requestContext.get().requestId;
    try {
      return await fetch(`${baseUrl}/internal/exports/${resource}/${action}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [HEADERS.INTERNAL_KEY]: this.key,
          ...(requestId ? { [HEADERS.REQUEST_ID]: requestId } : {}),
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal.aborted && (signal.reason as Error)?.name !== 'TimeoutError') {
        throw error; // cancelled by the user — not the service's fault
      }
      this.logger.warn(
        `${target.serviceName} unreachable (${action} ${resource}): ${(error as Error).message}`,
      );
      throw this.unavailable(resource);
    }
  }

  // 400 from the owning service = the table's filters are invalid → the
  // same 400 for the user; anything else → 503 naming the service
  private async fail(
    resource: ExportResourceKey,
    res: Response,
  ): Promise<never> {
    const body = (await res.json().catch(() => ({}))) as ErrorBody;
    if (res.status === HttpStatus.BAD_REQUEST) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        body.error?.message ?? 'Invalid table filters',
        body.error?.details ?? null,
      );
    }
    this.logger.warn(
      `${EXPORT_RESOURCES[resource].serviceName} answered ${res.status} for ${resource}: ${body.error?.message ?? ''}`,
    );
    throw this.unavailable(resource);
  }

  private unavailable(resource: ExportResourceKey): AppException {
    const target = EXPORT_RESOURCES[resource];
    return new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      ErrorCode.SERVICE_UNAVAILABLE,
      `${target.label} is unavailable, please try again`,
      { service: target.serviceName },
    );
  }
}
