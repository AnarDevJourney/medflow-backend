import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum InvoiceStatus {
  DRAFT = 'DRAFT',
  ISSUED = 'ISSUED',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  CANCELLED = 'CANCELLED',
}

// One invoice per closed visit (DATABASE.md §8, uq_invoices_encounter).
// Money columns are exact decimals as text ('72.00'); the database CHECK
// keeps total = subtotal - discount and paid ≤ total.
@Entity('invoices')
export class Invoice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // INV-2026-000057
  @Column({ type: 'varchar', length: 20 })
  invoiceNumber: string;

  @Column({ type: 'uuid' })
  encounterId: string;

  @Column({ type: 'uuid' })
  appointmentId: string;

  @Column({ type: 'uuid' })
  patientId: string;

  @Column({ type: 'varchar', length: 200 })
  patientName: string;

  @Column({ type: 'varchar', length: 20 })
  patientMrn: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  patientEmail: string | null;

  @Column({ type: 'varchar', length: 200 })
  doctorName: string;

  @Column({ type: 'varchar', length: 100 })
  departmentName: string;

  @Column({
    type: 'enum',
    enum: InvoiceStatus,
    enumName: 'invoice_status',
    default: InvoiceStatus.DRAFT,
  })
  status: InvoiceStatus;

  @Column({ type: 'numeric', precision: 12, scale: 2, default: 0 })
  subtotal: string;

  @Column({ type: 'numeric', precision: 12, scale: 2, default: 0 })
  discountAmount: string;

  @Column({ type: 'numeric', precision: 12, scale: 2, default: 0 })
  total: string;

  @Column({ type: 'numeric', precision: 12, scale: 2, default: 0 })
  paidAmount: string;

  @Column({ type: 'char', length: 3, default: 'AZN' })
  currency: string;

  @Column({ type: 'timestamptz', nullable: true })
  issuedAt: Date | null;

  @Column({ type: 'date', nullable: true })
  dueDate: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  cancelReason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
