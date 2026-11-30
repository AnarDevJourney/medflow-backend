import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HealthIndicatorService } from '@nestjs/terminus';
import { Client } from 'minio';
import { HealthChecksRegistry } from '@medflow/common';

export interface PresignedPost {
  url: string;
  fields: Record<string, string>;
  expiresAt: string;
}

export interface ObjectInfo {
  size: number;
  contentType: string | null;
}

const HEALTH_TIMEOUT_MS = 1500;

// MinIO access. Two clients with the same keys:
//   internal — the address file-service reaches (minio:9000): bucket
//              setup, stat, reading the first bytes, removing objects
//   signer   — the PUBLIC address the browser uses (the Nginx storage
//              proxy). It only signs: presigned URLs carry the host they
//              were signed for, so they must be made with the address the
//              browser will call. The region is fixed, so signing never
//              makes a network call.
// The bucket is private: nothing is readable without a signature.
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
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
    this.bucket = config.getOrThrow<string>('MINIO_BUCKET');

    this.internal = new Client({
      endPoint: config.getOrThrow<string>('MINIO_ENDPOINT'),
      port: Number(config.getOrThrow('MINIO_PORT')),
      useSSL: String(config.get('MINIO_USE_SSL')) === 'true',
      accessKey,
      secretKey,
      region,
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

  // Bucket on startup (DOC: "bucket created by file-service"). Any bucket
  // policy is removed — no anonymous access, ever. Fails the start if MinIO
  // is not reachable (compose waits for it to be healthy).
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
      this.logger.warn(
        `Bucket ${this.bucket} had a policy (public access) — removed`,
      );
    }
    this.registry.register(this.healthCheck);
  }

  // Browser upload straight to MinIO. The policy pins the exact key, the
  // Content-Type and the size (min = max = declared size): MinIO refuses
  // anything else, and the form is useless after expiresAt.
  async presignedPost(
    key: string,
    mimeType: string,
    sizeBytes: number,
    ttlSeconds: number,
  ): Promise<PresignedPost> {
    const expires = new Date(Date.now() + ttlSeconds * 1000);
    const policy = this.signer.newPostPolicy();
    policy.setBucket(this.bucket);
    policy.setKey(key);
    policy.setContentType(mimeType);
    policy.setContentLengthRange(sizeBytes, sizeBytes);
    policy.setExpires(expires);
    const result = await this.signer.presignedPostPolicy(policy);
    return {
      url: result.postURL,
      fields: result.formData,
      expiresAt: expires.toISOString(),
    };
  }

  // Short-lived GET. The response headers are part of the signature, so
  // the browser cannot turn an "attachment" into something else.
  presignedGet(
    key: string,
    ttlSeconds: number,
    opts: { fileName: string; mimeType: string; inline: boolean },
  ): Promise<string> {
    return this.signer.presignedGetObject(this.bucket, key, ttlSeconds, {
      'response-content-type': opts.mimeType,
      'response-content-disposition': contentDisposition(
        opts.inline ? 'inline' : 'attachment',
        opts.fileName,
      ),
      'response-cache-control': 'private, no-store',
    });
  }

  // null = no such object (not uploaded yet)
  async stat(key: string): Promise<ObjectInfo | null> {
    try {
      const s = await this.internal.statObject(this.bucket, key);
      const meta = s.metaData as Record<string, string | undefined>;
      return {
        size: s.size,
        contentType: meta['content-type'] ?? null,
      };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  // `length` bytes from `offset` (a range GET — never the whole object)
  async readRange(
    key: string,
    offset: number,
    length: number,
  ): Promise<Buffer> {
    if (length <= 0) return Buffer.alloc(0);
    const stream = await this.internal.getPartialObject(
      this.bucket,
      key,
      offset,
      length,
    );
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  }

  // Missing object = already gone, fine
  async remove(key: string): Promise<void> {
    try {
      await this.internal.removeObject(this.bucket, key);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  // "storage" entry of GET /health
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

const isNotFound = (error: unknown) => {
  const code = (error as { code?: string }).code;
  return code === 'NotFound' || code === 'NoSuchKey';
};

// RFC 6266: an ASCII fallback + the UTF-8 name (Azerbaijani / Russian
// letters survive)
function contentDisposition(type: 'inline' | 'attachment', name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
