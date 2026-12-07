import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type {
  BodyRegion,
  BodySide,
  BodySurface,
  FindingSeverity,
  FindingType,
} from '../body-map/body-regions';

// A mark on the body map of a visit (3D phase)
@Entity('body_findings')
export class BodyFinding {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  encounterId: string;

  @Column({ type: 'uuid' })
  patientId: string;

  @Column({ type: 'varchar', length: 20 })
  region: BodyRegion;

  @Column({ type: 'varchar', length: 10 })
  side: BodySide;

  @Column({ type: 'varchar', length: 10 })
  surface: BodySurface;

  @Column({ type: 'varchar', length: 20 })
  findingType: FindingType;

  @Column({ type: 'varchar', length: 10 })
  severity: FindingSeverity;

  // 0–10, pain only
  @Column({ type: 'smallint', nullable: true })
  painScore: number | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  // where on the 3D model (visual only; null from the 2D diagram)
  @Column({ type: 'numeric', precision: 7, scale: 4, nullable: true })
  pointX: string | null;

  @Column({ type: 'numeric', precision: 7, scale: 4, nullable: true })
  pointY: string | null;

  @Column({ type: 'numeric', precision: 7, scale: 4, nullable: true })
  pointZ: string | null;

  @Column({ type: 'uuid' })
  createdBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
