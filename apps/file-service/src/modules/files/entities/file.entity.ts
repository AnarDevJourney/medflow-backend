import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum FileCategory {
  LAB_RESULT = 'LAB_RESULT',
  PATIENT_DOCUMENT = 'PATIENT_DOCUMENT',
  AVATAR = 'AVATAR',
}

export enum FileOwnerType {
  PATIENT = 'PATIENT',
  LAB_ORDER = 'LAB_ORDER',
  USER = 'USER',
}

export enum FileStatus {
  PENDING = 'PENDING',
  AVAILABLE = 'AVAILABLE',
  FAILED = 'FAILED',
}

// Metadata of one object in MinIO (DATABASE.md §9 + upload status).
// Other services keep only the id.
@Entity('files')
export class FileRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 63 })
  bucket: string;

  @Column({ type: 'varchar', length: 500 })
  objectKey: string;

  @Column({ type: 'varchar', length: 255 })
  originalName: string;

  @Column({ type: 'varchar', length: 100 })
  mimeType: string;

  // bigint comes back as a string from pg; ≤ 100 MB fits a JS number
  @Column({
    type: 'bigint',
    transformer: { to: (v: number) => v, from: (v: string) => Number(v) },
  })
  sizeBytes: number;

  @Column({ type: 'enum', enum: FileCategory, enumName: 'file_category' })
  category: FileCategory;

  @Column({ type: 'enum', enum: FileOwnerType, enumName: 'file_owner_type' })
  ownerType: FileOwnerType;

  @Column({ type: 'uuid' })
  ownerId: string;

  @Column({ type: 'uuid', nullable: true })
  patientId: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  patientName: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  patientMrn: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  description: string | null;

  @Column({
    type: 'enum',
    enum: FileStatus,
    enumName: 'file_status',
    default: FileStatus.PENDING,
  })
  status: FileStatus;

  @Column({ type: 'varchar', length: 50, nullable: true })
  failureReason: string | null;

  @Column({ type: 'uuid' })
  uploadedBy: string;

  @Column({ type: 'varchar', length: 200 })
  uploadedByName: string;

  @Column({ type: 'timestamptz', nullable: true })
  uploadedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  deletedBy: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  deletedByName: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  purgedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
