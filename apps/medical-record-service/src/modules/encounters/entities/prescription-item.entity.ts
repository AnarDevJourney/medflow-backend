import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import {
  MedicationForm,
  MedicationRoute,
} from '../../medications/entities/medication.entity';

// One medication line of a prescription
@Entity('prescription_items')
export class PrescriptionItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  prescriptionId: string;

  // the catalogue drug; null = typed by hand
  @Column({ type: 'uuid', nullable: true })
  medicationId: string | null;

  // the catalogue's international name, or what the doctor typed
  @Column({ type: 'varchar', length: 150 })
  medicationName: string;

  @Column({
    type: 'enum',
    enum: MedicationForm,
    enumName: 'medication_form',
    nullable: true,
  })
  form: MedicationForm | null;

  @Column({ type: 'varchar', length: 50 })
  dosage: string;

  @Column({ type: 'varchar', length: 100 })
  frequency: string;

  @Column({
    type: 'enum',
    enum: MedicationRoute,
    enumName: 'medication_route',
    default: MedicationRoute.ORAL,
  })
  route: MedicationRoute;

  @Column({ type: 'smallint' })
  durationDays: number;

  @Column({ type: 'text', nullable: true })
  instructions: string | null;

  // the line's place in the prescription
  @Column({ type: 'smallint', default: 0 })
  position: number;
}
