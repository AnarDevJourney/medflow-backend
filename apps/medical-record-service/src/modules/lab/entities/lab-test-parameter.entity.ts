import { Column, Entity, PrimaryColumn } from 'typeorm';
import { ColumnNumericTransformer } from '@medflow/database';

const numeric = new ColumnNumericTransformer();

// What a test measures, with the adult reference range (phase 8.4)
@Entity('lab_test_parameters')
export class LabTestParameter {
  @PrimaryColumn({ type: 'varchar', length: 20 })
  testCode: string;

  @PrimaryColumn({ type: 'varchar', length: 20 })
  code: string;

  @Column({ type: 'varchar', length: 100 })
  nameEn: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  nameAz: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  nameRu: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  unit: string | null;

  // null = no limit on that side
  @Column({
    type: 'numeric',
    precision: 10,
    scale: 3,
    nullable: true,
    transformer: numeric,
  })
  refLow: number | null;

  @Column({
    type: 'numeric',
    precision: 10,
    scale: 3,
    nullable: true,
    transformer: numeric,
  })
  refHigh: number | null;

  @Column({ type: 'smallint', default: 1 })
  decimals: number;

  @Column({ type: 'smallint', default: 0 })
  position: number;
}
