import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { ExportActorDto, ExportColumnType } from '@medflow/common';

export enum ExportStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  READY = 'READY',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
}

export const ACTIVE_STATUSES = [ExportStatus.PENDING, ExportStatus.PROCESSING];

// One column as the user asked for it (order = file order)
export interface StoredColumn {
  key: string;
  header: string;
  type: ExportColumnType;
  labels?: Record<string, string>;
}

// What the user asked for — enough to build the file again (retry)
export interface StoredRequest {
  query: Record<string, unknown>;
  ids?: string[];
  page?: number;
  limit?: number;
  columns: StoredColumn[];
  sheetName: string;
}

// A background export (migration 1795800000000)
@Entity('export_jobs')
export class ExportJob {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @Column({ type: 'varchar', length: 40 })
  resource: string;

  @Column({ type: 'varchar', length: 4 })
  format: 'xlsx' | 'csv';

  @Column({ type: 'varchar', length: 2 })
  locale: 'az' | 'ru' | 'en';

  @Column({ type: 'varchar', length: 10 })
  scope: 'selected' | 'page' | 'all';

  @Column({ type: 'jsonb' })
  request: StoredRequest;

  @Column({ type: 'jsonb' })
  actor: ExportActorDto;

  @Column({ type: 'varchar', length: 12, default: ExportStatus.PENDING })
  status: ExportStatus;

  @Column({ type: 'integer' })
  totalRows: number;

  @Column({ type: 'integer', default: 0 })
  processedRows: number;

  @Column({ type: 'varchar', length: 120 })
  fileName: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  objectKey: string | null;

  // bigint comes back as a string from pg
  @Column({
    type: 'bigint',
    nullable: true,
    transformer: {
      to: (value: number | null) => value,
      from: (value: string | null) => (value === null ? null : Number(value)),
    },
  })
  sizeBytes: number | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  errorCode: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  errorMessage: string | null;

  @Column({ type: 'integer', default: 0 })
  attempts: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
