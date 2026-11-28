import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AppException, ErrorCode } from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import { RecordEvents } from '@medflow/contracts';
import { OutboxService } from '@medflow/kafka';
import { PatientClient } from '../../clients/patient.client';
import { checkAllergies } from '../medications/allergy-check';
import { fold } from '../medications/allergy-groups';
import {
  Medication,
  MedicationRoute,
} from '../medications/entities/medication.entity';
import { MedicationsService } from '../medications/medications.service';
import {
  CreatePrescriptionDto,
  PrescriptionItemDto,
} from './dto/prescription.dto';
import {
  AGGREGATE,
  assertDoctor,
  lockedOpenOwn,
  notFound,
  toEncounterRef,
} from './encounter-access';
import { EncounterDetailService } from './encounter-detail.service';
import { EncounterDetailResponse } from './encounter.mapper';
import { Encounter, EncounterStatus } from './entities/encounter.entity';
import { PrescriptionItem } from './entities/prescription-item.entity';
import {
  Prescription,
  PrescriptionStatus,
} from './entities/prescription.entity';

// A line ready to save: the catalogue drug (if any) resolved
interface Line {
  dto: PrescriptionItemDto;
  drug: Medication | null;
  medicationName: string;
}

const fieldError = (
  status: HttpStatus,
  code: ErrorCode,
  message: string,
  field: string,
  reason?: string,
) =>
  new AppException(
    status,
    code,
    message,
    reason ? { reason, field } : { field },
  );

// DOC 6.4 — prescriptions with the allergy check. Written by the visit's
// own doctor in an open visit. Before saving, every line is compared with
// the patient's DRUG allergies (patient-service); a match answers
// 422 ALLERGY_WARNING with the matches unless the doctor resent with
// acknowledgeAllergyWarning (stored on the prescription for audit).
@Injectable()
export class PrescriptionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly detail: EncounterDetailService,
    private readonly medications: MedicationsService,
    private readonly patients: PatientClient,
  ) {}

  async create(
    encounterId: string,
    dto: CreatePrescriptionDto,
    actor: CurrentUserData,
  ): Promise<EncounterDetailResponse> {
    // Fail fast without a lock, then the HTTP call outside the transaction
    const visit = await this.dataSource.manager.findOneBy(Encounter, {
      id: encounterId,
    });
    if (!visit) throw notFound();
    assertDoctor(visit.doctorId, actor, 'write prescriptions in this visit');
    if (visit.status !== EncounterStatus.OPEN) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.INVALID_STATUS,
        `Cannot write prescriptions in a visit that is ${visit.status}`,
        { status: visit.status },
      );
    }
    const lines = await this.resolveLines(dto.items);

    const [allergies, catalogue] = await Promise.all([
      this.patients.allergies(visit.patientId),
      this.medications.allergyCatalogue(),
    ]);
    const matches = checkAllergies(
      lines.map((l) => ({ medicationName: l.medicationName, drug: l.drug })),
      allergies,
      catalogue,
    );
    if (matches.length > 0 && dto.acknowledgeAllergyWarning !== true) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ErrorCode.ALLERGY_WARNING,
        'The patient is allergic to a medication in this prescription',
        { matches },
      );
    }

    return this.dataSource.transaction(async (em) => {
      const encounter = await lockedOpenOwn(
        em,
        encounterId,
        actor,
        'write prescriptions in',
      );
      const prescription = await em.save(
        em.create(Prescription, {
          encounterId: encounter.id,
          patientId: encounter.patientId,
          doctorId: actor.id,
          doctorName: encounter.doctorName,
          notes: dto.notes ?? null,
          // only a warning that was actually shown counts as acknowledged
          allergyWarningAcknowledged: matches.length > 0,
        }),
      );
      await em.insert(
        PrescriptionItem,
        lines.map((l, position) => ({
          prescriptionId: prescription.id,
          medicationId: l.drug?.id ?? null,
          medicationName: l.medicationName,
          form: l.drug?.form ?? l.dto.form ?? null,
          dosage: l.dto.dosage,
          frequency: l.dto.frequency,
          route: l.dto.route ?? l.drug?.defaultRoute ?? MedicationRoute.ORAL,
          durationDays: l.dto.durationDays,
          instructions: l.dto.instructions ?? null,
          position,
        })),
      );
      await this.event(
        em,
        RecordEvents.PRESCRIPTION_CREATED,
        encounter,
        prescription,
        lines.length,
        actor,
      );
      return this.detail.of(encounter, em);
    });
  }

  // A wrong prescription is cancelled, not deleted (it may have been
  // printed); a new one is written instead
  async cancel(
    encounterId: string,
    prescriptionId: string,
    actor: CurrentUserData,
  ): Promise<EncounterDetailResponse> {
    return this.dataSource.transaction(async (em) => {
      const encounter = await lockedOpenOwn(
        em,
        encounterId,
        actor,
        'cancel prescriptions in',
      );
      const row = await em.findOneBy(Prescription, {
        id: prescriptionId,
        encounterId: encounter.id,
      });
      if (!row) throw notFound('Prescription');
      if (row.status !== PrescriptionStatus.ACTIVE) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_STATUS,
          `The prescription is already ${row.status}`,
          { status: row.status },
        );
      }
      row.status = PrescriptionStatus.CANCELLED;
      row.cancelledAt = new Date();
      await em.save(row);
      const itemCount = await em.countBy(PrescriptionItem, {
        prescriptionId: row.id,
      });
      await this.event(
        em,
        RecordEvents.PRESCRIPTION_CANCELLED,
        encounter,
        row,
        itemCount,
        actor,
      );
      return this.detail.of(encounter, em);
    });
  }

  // Catalogue lines must exist and be switched on; the catalogue's name is
  // kept. The same drug twice in one prescription is a mistake.
  private async resolveLines(items: PrescriptionItemDto[]): Promise<Line[]> {
    const ids = [
      ...new Set(
        items.flatMap((i) => (i.medicationId ? [i.medicationId] : [])),
      ),
    ];
    const drugs = new Map(
      (await this.medications.findByIds(ids)).map((m) => [m.id, m] as const),
    );
    const seen = new Set<string>();
    return items.map((dto, i) => {
      const drug = dto.medicationId ? drugs.get(dto.medicationId) : undefined;
      if (dto.medicationId && !drug) {
        throw fieldError(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_ERROR,
          'Unknown medication',
          `items.${i}.medicationId`,
        );
      }
      if (drug && !drug.isActive) {
        throw fieldError(
          HttpStatus.UNPROCESSABLE_ENTITY,
          ErrorCode.BUSINESS_RULE,
          'This medication is switched off in the catalogue',
          `items.${i}.medicationId`,
          'MEDICATION_INACTIVE',
        );
      }
      const medicationName = drug ? drug.name : (dto.medicationName as string);
      const key = drug ? `id:${drug.id}` : `name:${fold(medicationName)}`;
      if (seen.has(key)) {
        throw fieldError(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_ERROR,
          'This medication is already in the prescription',
          `items.${i}.medicationName`,
        );
      }
      seen.add(key);
      return { dto, drug: drug ?? null, medicationName };
    });
  }

  private event(
    em: EntityManager,
    eventType:
      | typeof RecordEvents.PRESCRIPTION_CREATED
      | typeof RecordEvents.PRESCRIPTION_CANCELLED,
    encounter: Encounter,
    row: Prescription,
    itemCount: number,
    actor: CurrentUserData,
  ) {
    return this.outbox.add(em, {
      eventType,
      aggregateType: AGGREGATE,
      aggregateId: encounter.id,
      actor,
      payload: {
        ...toEncounterRef(encounter),
        prescriptionId: row.id,
        itemCount,
        allergyWarningAcknowledged: row.allergyWarningAcknowledged,
      },
    });
  }
}
