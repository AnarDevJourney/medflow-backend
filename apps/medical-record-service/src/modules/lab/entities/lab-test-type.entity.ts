import { Column, Entity, PrimaryColumn } from 'typeorm';

export enum LabCategory {
  HEMATOLOGY = 'HEMATOLOGY',
  BIOCHEMISTRY = 'BIOCHEMISTRY',
  URINALYSIS = 'URINALYSIS',
  IMMUNOLOGY = 'IMMUNOLOGY',
  MICROBIOLOGY = 'MICROBIOLOGY',
}

export enum SampleType {
  BLOOD = 'BLOOD',
  URINE = 'URINE',
  STOOL = 'STOOL',
  SWAB = 'SWAB',
  OTHER = 'OTHER',
}

// A test the clinic runs (seeded). code = billing's 'LAB-<code>'.
@Entity('lab_test_types')
export class LabTestType {
  @PrimaryColumn({ type: 'varchar', length: 20 })
  code: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  nameAz: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  nameRu: string | null;

  @Column({ type: 'enum', enum: LabCategory, enumName: 'lab_category' })
  category: LabCategory;

  @Column({ type: 'enum', enum: SampleType, enumName: 'sample_type' })
  sampleType: SampleType;

  @Column({ type: 'varchar', length: 30, nullable: true })
  unit: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  referenceRange: string | null;

  @Column({ type: 'smallint', default: 24 })
  turnaroundHours: number;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}
