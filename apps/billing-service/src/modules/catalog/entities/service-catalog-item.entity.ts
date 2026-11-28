import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum ServiceCategory {
  CONSULTATION = 'CONSULTATION',
  LAB_TEST = 'LAB_TEST',
  OTHER = 'OTHER',
}

// One priced service (DATABASE.md §8). Invoices copy name and price at
// creation, so a later change never rewrites an old invoice.
@Entity('service_catalog')
export class ServiceCatalogItem {
  // 'CONSULT-CARD', 'LAB-CBC', 'ECG'
  @PrimaryColumn({ type: 'varchar', length: 30 })
  code: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  nameAz: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  nameRu: string | null;

  @Column({ type: 'enum', enum: ServiceCategory, enumName: 'service_category' })
  category: ServiceCategory;

  // exact decimal as text: '12.00'
  @Column({ type: 'numeric', precision: 10, scale: 2 })
  price: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'uuid', nullable: true })
  updatedBy: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  updatedByName: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
