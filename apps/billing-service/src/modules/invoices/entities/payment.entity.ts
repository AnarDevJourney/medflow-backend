import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export enum PaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  BANK_TRANSFER = 'BANK_TRANSFER',
}

// Money taken for an invoice (DOC 6.6 step 6). Never edited or deleted.
@Entity('payments')
export class Payment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  invoiceId: string;

  @Column({ type: 'numeric', precision: 12, scale: 2 })
  amount: string;

  @Column({ type: 'enum', enum: PaymentMethod, enumName: 'payment_method' })
  method: PaymentMethod;

  // card slip / transfer number
  @Column({ type: 'varchar', length: 100, nullable: true })
  reference: string | null;

  @Column({ type: 'uuid' })
  receivedBy: string;

  @Column({ type: 'varchar', length: 200 })
  receivedByName: string;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  paidAt: Date;
}
