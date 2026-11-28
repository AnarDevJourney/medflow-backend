import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum LabPriority {
  ROUTINE = 'ROUTINE',
  URGENT = 'URGENT',
}

export enum LabOrderStatus {
  ORDERED = 'ORDERED',
  SAMPLE_COLLECTED = 'SAMPLE_COLLECTED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

// A test ordered in a visit (DOC 6.5): ORDERED (doctor) → SAMPLE_COLLECTED
// → COMPLETED (nurse), or CANCELLED by the doctor while ORDERED and the
// visit is open. Patient and test are snapshots for the nurses' queue.
@Entity('lab_orders')
export class LabOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  encounterId: string;

  @Column({ type: 'uuid' })
  patientId: string;

  @Column({ type: 'varchar', length: 200 })
  patientName: string;

  @Column({ type: 'varchar', length: 20 })
  patientMrn: string;

  // whose nurses process it
  @Column({ type: 'uuid' })
  departmentId: string;

  @Column({ type: 'uuid' })
  orderedBy: string;

  @Column({ type: 'varchar', length: 200 })
  orderedByName: string;

  @Column({ type: 'varchar', length: 20 })
  testCode: string;

  @Column({ type: 'varchar', length: 150 })
  testName: string;

  @Column({
    type: 'enum',
    enum: LabPriority,
    enumName: 'lab_priority',
    default: LabPriority.ROUTINE,
  })
  priority: LabPriority;

  @Column({
    type: 'enum',
    enum: LabOrderStatus,
    enumName: 'lab_order_status',
    default: LabOrderStatus.ORDERED,
  })
  status: LabOrderStatus;

  @Column({ type: 'text', nullable: true })
  clinicalNotes: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  sampleCollectedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  sampleCollectedBy: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  sampleCollectedByName: string | null;

  // a single-value test's value as text ('13.2'); panels keep values in
  // lab_result_values
  @Column({ type: 'varchar', length: 100, nullable: true })
  resultValue: string | null;

  @Column({ type: 'text', nullable: true })
  resultSummary: string | null;

  @Column({ type: 'boolean', nullable: true })
  isAbnormal: boolean | null;

  // file-service PDF (phase 10)
  @Column({ type: 'uuid', nullable: true })
  resultFileId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  completedBy: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  completedByName: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  cancelledBy: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  cancelledByName: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
