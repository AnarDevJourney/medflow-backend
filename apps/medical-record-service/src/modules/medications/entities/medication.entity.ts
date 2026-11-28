import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum MedicationForm {
  TABLET = 'TABLET',
  CAPSULE = 'CAPSULE',
  SYRUP = 'SYRUP',
  SUSPENSION = 'SUSPENSION',
  SOLUTION = 'SOLUTION',
  POWDER = 'POWDER',
  INJECTION = 'INJECTION',
  DROPS = 'DROPS',
  EYE_DROPS = 'EYE_DROPS',
  NASAL_SPRAY = 'NASAL_SPRAY',
  INHALER = 'INHALER',
  NEBULIZER = 'NEBULIZER',
  CREAM = 'CREAM',
  OINTMENT = 'OINTMENT',
  GEL = 'GEL',
  SUPPOSITORY = 'SUPPOSITORY',
}

export enum MedicationRoute {
  ORAL = 'ORAL',
  IV = 'IV',
  IM = 'IM',
  SC = 'SC',
  TOPICAL = 'TOPICAL',
  INHALATION = 'INHALATION',
  OTHER = 'OTHER',
}

// A drug in one form (DATABASE.md §7, phase 8.3). Doctors pick it while
// writing a prescription; the defaults fill the line. allergyGroups drive
// the allergy check (allergy-groups.ts).
@Entity('medications')
export class Medication {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // international non-proprietary name: "Amoxicillin"
  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  nameAz: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  nameRu: string | null;

  @Column({ type: 'text', array: true, default: '{}' })
  brandNames: string[];

  // therapeutic class: ANTIBIOTIC, NSAID … (the UI translates it)
  @Column({ type: 'varchar', length: 40 })
  drugClass: string;

  @Column({ type: 'text', array: true, default: '{}' })
  allergyGroups: string[];

  @Column({ type: 'enum', enum: MedicationForm, enumName: 'medication_form' })
  form: MedicationForm;

  @Column({ type: 'varchar', length: 50, nullable: true })
  defaultDosage: string | null;

  @Column({
    type: 'enum',
    enum: MedicationRoute,
    enumName: 'medication_route',
    default: MedicationRoute.ORAL,
  })
  defaultRoute: MedicationRoute;

  @Column({ type: 'smallint', nullable: true })
  defaultTimesPerDay: number | null;

  @Column({ type: 'smallint', nullable: true })
  defaultDurationDays: number | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
