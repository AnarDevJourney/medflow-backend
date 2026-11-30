import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { StorageService } from '../storage/storage.service';
import { FileRecord, FileStatus } from './entities/file.entity';

const QUEUE = 'file-jobs';
const SWEEP = 'sweep-uploads';
const PURGE = 'purge-deleted';
const BATCH = 200;
// A PENDING upload is abandoned when its presigned POST expired this long ago
const PENDING_GRACE_MINUTES = 15;
// FAILED rows are kept a day (support can see why), then dropped
const FAILED_KEEP_HOURS = 24;

// BullMQ jobs of file-service (DOC 6.8):
//   sweep-uploads  every 15 min: PENDING uploads never completed (tab
//                  closed, cancelled without DELETE) and old FAILED ones →
//                  object (if any) and row removed. Never AVAILABLE files.
//   purge-deleted  daily 04:00: objects of files soft-deleted more than
//                  FILE_PURGE_AFTER_DAYS ago are removed; the row stays
//                  (purged_at), nothing clinical is hard-deleted.
@Injectable()
export class FileJobsService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(FileJobsService.name);
  private queue?: Queue;
  private worker?: Worker;
  private readonly uploadTtl: number;
  private readonly purgeAfterDays: number;

  constructor(
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
  ) {
    this.uploadTtl = Number(config.getOrThrow('FILE_UPLOAD_URL_TTL_SECONDS'));
    this.purgeAfterDays = Number(config.getOrThrow('FILE_PURGE_AFTER_DAYS'));
  }

  async onApplicationBootstrap() {
    const url = this.config.getOrThrow<string>('REDIS_URL');
    const connection = () => new Redis(url, { maxRetriesPerRequest: null });
    this.queue = new Queue(QUEUE, { connection: connection() });
    const opts = { removeOnComplete: true, removeOnFail: 100 };
    await this.queue.upsertJobScheduler(
      SWEEP,
      { pattern: '*/15 * * * *', tz: 'Asia/Baku' },
      { name: SWEEP, opts },
    );
    await this.queue.upsertJobScheduler(
      PURGE,
      { pattern: '0 4 * * *', tz: 'Asia/Baku' },
      { name: PURGE, opts },
    );
    this.worker = new Worker(QUEUE, (job) => this.run(job), {
      connection: connection(),
      concurrency: 1,
    });
    this.worker.on('failed', (job, error) =>
      this.logger.error(`Job ${job?.name} failed: ${error.message}`),
    );
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }

  private run(job: Job): Promise<number> {
    return job.name === PURGE
      ? this.purgeDeleted()
      : this.sweepAbandonedUploads();
  }

  async sweepAbandonedUploads(): Promise<number> {
    const pendingBefore = new Date(
      Date.now() - (this.uploadTtl + PENDING_GRACE_MINUTES * 60) * 1000,
    );
    const failedBefore = new Date(Date.now() - FAILED_KEEP_HOURS * 3600 * 1000);
    let removed = 0;
    for (;;) {
      const rows = await this.dataSource
        .getRepository(FileRecord)
        .createQueryBuilder('f')
        .where(
          '(f.status = :pending AND f.createdAt < :pendingBefore) OR (f.status = :failed AND f.createdAt < :failedBefore)',
          {
            pending: FileStatus.PENDING,
            failed: FileStatus.FAILED,
            pendingBefore,
            failedBefore,
          },
        )
        .orderBy('f.createdAt', 'ASC')
        .take(BATCH)
        .getMany();
      if (rows.length === 0) break;
      for (const row of rows) {
        // object first: if MinIO fails the row stays and the next run retries
        await this.storage.remove(row.objectKey);
        await this.dataSource
          .getRepository(FileRecord)
          .delete({ id: row.id, status: row.status });
        removed++;
      }
      if (rows.length < BATCH) break;
    }
    if (removed) this.logger.log(`Removed ${removed} abandoned uploads`);
    return removed;
  }

  async purgeDeleted(): Promise<number> {
    const before = new Date(
      Date.now() - this.purgeAfterDays * 24 * 3600 * 1000,
    );
    let purged = 0;
    for (;;) {
      const rows = await this.dataSource
        .getRepository(FileRecord)
        .createQueryBuilder('f')
        .where('f.deletedAt IS NOT NULL AND f.purgedAt IS NULL')
        .andWhere('f.deletedAt <= :before', { before })
        .orderBy('f.deletedAt', 'ASC')
        .take(BATCH)
        .getMany();
      if (rows.length === 0) break;
      for (const row of rows) {
        await this.storage.remove(row.objectKey);
        await this.dataSource
          .getRepository(FileRecord)
          .update({ id: row.id }, { purgedAt: new Date() });
        purged++;
      }
      if (rows.length < BATCH) break;
    }
    if (purged) this.logger.log(`Removed objects of ${purged} deleted files`);
    return purged;
  }
}
