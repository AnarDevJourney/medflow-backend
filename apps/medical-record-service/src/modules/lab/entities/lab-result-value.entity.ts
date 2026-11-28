import { Column, Entity, PrimaryColumn } from 'typeorm';
import { ColumnNumericTransformer } from '@medflow/database';

const numeric = new ColumnNumericTransformer();

export type ResultFlag = 'LOW' | 'HIGH';

// One measured value of a completed order; unit / range / flag as they
// were when the result was entered
@Entity('lab_result_values')
export class LabResultValue {
  @PrimaryColumn({ type: 'uuid' })
  labOrderId: string;

  @PrimaryColumn({ type: 'varchar', length: 20 })
  parameterCode: string;

  @Column({ type: 'varchar', length: 100 })
  nameEn: string;

  @Column({ type: 'numeric', precision: 12, scale: 3, transformer: numeric })
  value: number;

  @Column({ type: 'varchar', length: 30, nullable: true })
  unit: string | null;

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

  @Column({ type: 'varchar', length: 4, nullable: true })
  flag: ResultFlag | null;

  @Column({ type: 'smallint', default: 0 })
  position: number;
}
