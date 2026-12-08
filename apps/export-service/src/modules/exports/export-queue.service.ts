import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { DataSource, In, LessThan } from 'typeorm';
import { ExportStorageService } from '../storage/export-storage.service';
import { ExportJob, ExportStatus } from './entities/export-job.entity';
import { ExportRunner } from './export-runner.service';

const QUEUE = 'export-jobs';
const RUN = 'run-export';
const EXPIRE = 'expire-files';
const EXPIRE_BATCH = 200;

interface RunData {
  exportId: string;
}

// BullMQ of export-service:
//   run-export    one per background export (EXPORT_WORKER_CONCURRENCY at
//                 a time). BullMQ re-runs a job whose worker died (stalled).
//   expire-files  every 10 min: READY files past expires_at are removed
//                 from MinIO, the row becomes EXPIRED (kept for the list).
@Injectable()
export class ExportQueueService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(ExportQueueService.name);
  private queue?: Queue;
  private worker?: Worker;

  constructor(
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly runner: ExportRunner,
    private readonly storage: ExportStorageService,
  ) {}

  async onApplicationBootstrap() {
    const url = this.config.getOrThrow<string>('REDIS_URL');
    const connection = () => new Redis(url, { maxRetriesPerRequest: null });
    this.queue = new Queue(QUEUE, { connection: connection() });
    await this.queue.upsertJobScheduler(
      EXPIRE,
      { pattern: '*/10 * * * *', tz: 'Asia/Baku' },
      { name: EXPIRE, opts: { removeOnComplete: true, removeOnFail: 100 } },
    );
    this.worker = new Worker(QUEUE, (job) => this.run(job), {
      connection: connection(),
      concurrency: Number(this.config.getOrThrow('EXPORT_WORKER_CONCURRENCY')),
    });
    this.worker.on('failed', (job, error) =>
      this.logger.error(`Job ${job?.name} failed: ${error.message}`),
    );
    await this.requeuePending();
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }

  // jobId = export id + attempt: a retry is a new BullMQ job, a duplicate
  // add of the same attempt is ignored
  async enqueue(job: Pick<ExportJob, 'id' | 'attempts'>): Promise<void> {
    await this.queue!.add(RUN, { exportId: job.id } satisfies RunData, {
      jobId: `${job.id}-${job.attempts}`,
      attempts: 1,
      removeOnComplete: true,
      removeOnFail: 100,
    });
  }

  // A cancelled export that has not started yet leaves the queue
  async dequeue(job: Pick<ExportJob, 'id' | 'attempts'>): Promise<void> {
    await this.queue!.remove(`${job.id}-${job.attempts}`).catch(() => 0);
  }

  private run(job: Job): Promise<unknown> {
    if (job.name === EXPIRE) return this.expireFiles();
    return this.runner.runJob((job.data as RunData).exportId);
  }

  // PENDING rows whose BullMQ job is gone (Redis flushed) go back in
  private async requeuePending() {
    const pending = await this.dataSource
      .getRepository(ExportJob)
      .find({
        where: { status: In([ExportStatus.PENDING]) },
        select: ['id', 'attempts'],
      });
    for (const job of pending) await this.enqueue(job);
    if (pending.length)
      this.logger.log(`Re-queued ${pending.length} pending exports`);
  }

  async expireFiles(): Promise<number> {
    const repo = this.dataSource.getRepository(ExportJob);
    let expired = 0;
    for (;;) {
      const rows = await repo.find({
        where: { status: ExportStatus.READY, expiresAt: LessThan(new Date()) },
        select: ['id', 'objectKey'],
        take: EXPIRE_BATCH,
      });
      if (rows.length === 0) break;
      for (const row of rows) {
        if (row.objectKey) await this.storage.discard(row.objectKey);
        await repo.update(
          { id: row.id, status: ExportStatus.READY },
          { status: ExportStatus.EXPIRED, objectKey: null },
        );
        expired += 1;
      }
      if (rows.length < EXPIRE_BATCH) break;
    }
    if (expired) this.logger.log(`Expired ${expired} export files`);
    return expired;
  }
}
