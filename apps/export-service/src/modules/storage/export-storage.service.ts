import {
  Global,
  Injectable,
  Logger,
  Module,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HealthIndicatorService, TerminusModule } from '@nestjs/terminus';
import { Client } from 'minio';
import { PassThrough, type Readable } from 'node:stream';
import { HealthChecksRegistry } from '@medflow/common';

const HEALTH_TIMEOUT_MS = 1500;
const MB = 1024 * 1024;

// MinIO for export files (own private bucket, EXPORT_BUCKET). Same two
// clients as file-service:
//   internal — the address export-service reaches (bucket, upload, remove)
//   signer   — the browser's address (Nginx storage proxy); only signs
//              download links, never makes a network call (fixed region)
// Uploads are multipart and streamed: the client cuts the stream into
// EXPORT_PART_SIZE_MB parts, so memory per upload is about one part,
// whatever the file size.
@Injectable()
export class ExportStorageService implements OnModuleInit {
  private readonly logger = new Logger(ExportStorageService.name);
  private readonly internal: Client;
  private readonly signer: Client;
  readonly bucket: string;

  constructor(
    config: ConfigService,
    private readonly registry: HealthChecksRegistry,
    private readonly indicator: HealthIndicatorService,
  ) {
    const accessKey = config.getOrThrow<string>('MINIO_ACCESS_KEY');
    const secretKey = config.getOrThrow<string>('MINIO_SECRET_KEY');
    const region = config.getOrThrow<string>('MINIO_REGION');
    this.bucket = config.getOrThrow<string>('EXPORT_BUCKET');

    this.internal = new Client({
      endPoint: config.getOrThrow<string>('MINIO_ENDPOINT'),
      port: Number(config.getOrThrow('MINIO_PORT')),
      useSSL: String(config.get('MINIO_USE_SSL')) === 'true',
      accessKey,
      secretKey,
      region,
      partSize: Number(config.getOrThrow('EXPORT_PART_SIZE_MB')) * MB,
    });

    const pub = new URL(config.getOrThrow<string>('MINIO_PUBLIC_URL'));
    const useSSL = pub.protocol === 'https:';
    this.signer = new Client({
      endPoint: pub.hostname,
      port: pub.port ? Number(pub.port) : useSSL ? 443 : 80,
      useSSL,
      accessKey,
      secretKey,
      region,
      pathStyle: true,
    });
  }

  // Private bucket on startup; any policy (public access) is removed
  async onModuleInit() {
    if (!(await this.internal.bucketExists(this.bucket))) {
      await this.internal.makeBucket(this.bucket);
      this.logger.log(`Bucket ${this.bucket} created`);
    }
    const policy = await this.internal
      .getBucketPolicy(this.bucket)
      .catch(() => '');
    if (policy) {
      await this.internal.setBucketPolicy(this.bucket, '');
      this.logger.warn(`Bucket ${this.bucket} had a policy — removed`);
    }
    this.registry.register(this.healthCheck);
  }

  // Streams `body` into the object (multipart, size unknown up front).
  // On failure the half-uploaded parts are removed.
  //
  // minio-js reads the stream with body.pipe(…), and pipe() does not pass
  // errors on: a body destroyed with an error (source cut, cancel) would
  // leave putObject waiting forever. So minio gets a relay: when `body`
  // fails, the relay is ended (minio finishes and lets go), the object is
  // removed and the body's error is thrown at once.
  async upload(
    key: string,
    body: Readable,
    contentType: string,
  ): Promise<void> {
    const relay = new PassThrough();
    const failed = new Promise<never>((_, reject) => {
      const fail = (error: Error) => {
        relay.end();
        reject(error);
      };
      body.once('error', fail);
      body.once('close', () => {
        if (!body.readableEnded) fail(new Error('Upload source closed early'));
      });
    });
    failed.catch(() => {}); // settled through the race below
    body.pipe(relay);
    const put = this.internal.putObject(this.bucket, key, relay, undefined, {
      'Content-Type': contentType,
    });
    const stored = put.catch((error: Error) => {
      throw new StorageUploadError(error.message);
    });
    try {
      await Promise.race([stored, failed]);
    } catch (error) {
      await put.catch(() => {});
      await this.discard(key);
      throw error;
    }
  }

  async size(key: string): Promise<number> {
    return (await this.internal.statObject(this.bucket, key)).size;
  }

  // Short-lived download link; the file name and "attachment" are part of
  // the signature
  presignedGet(
    key: string,
    ttlSeconds: number,
    fileName: string,
    contentType: string,
  ): Promise<string> {
    return this.signer.presignedGetObject(this.bucket, key, ttlSeconds, {
      'response-content-type': contentType,
      'response-content-disposition': attachment(fileName),
      'response-cache-control': 'private, no-store',
    });
  }

  // The object and any unfinished multipart upload of it; missing = fine
  async discard(key: string): Promise<void> {
    await this.internal
      .removeIncompleteUpload(this.bucket, key)
      .catch(() => {});
    await this.internal
      .removeObject(this.bucket, key)
      .catch((error: unknown) => {
        if (!isNotFound(error)) throw error;
      });
  }

  private readonly healthCheck = async () => {
    const result = this.indicator.check('storage');
    try {
      const exists = await Promise.race([
        this.internal.bucketExists(this.bucket),
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(new Error(`timeout of ${HEALTH_TIMEOUT_MS}ms exceeded`)),
            HEALTH_TIMEOUT_MS,
          ),
        ),
      ]);
      return exists
        ? result.up()
        : result.down({ message: `bucket ${this.bucket} missing` });
    } catch (error) {
      return result.down({ message: (error as Error).message });
    }
  };
}

// MinIO refused or failed the upload (not the data source)
export class StorageUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageUploadError';
  }
}

// attachment; filename="orders.xlsx"; filename*=UTF-8''… (RFC 6266 / 5987)
export function attachment(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

function isNotFound(error: unknown): boolean {
  const code = (error as { code?: string }).code;
  return code === 'NoSuchKey' || code === 'NotFound';
}

@Global()
@Module({
  imports: [TerminusModule],
  providers: [ExportStorageService],
  exports: [ExportStorageService],
})
export class ExportStorageModule {}
