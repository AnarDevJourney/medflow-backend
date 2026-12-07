import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { LabOrder } from '../lab/entities/lab-order.entity';
import { toLabOrderResponses } from '../lab/lab.mapper';
import { Medication } from '../medications/entities/medication.entity';
import {
  EncounterDetailResponse,
  Icd10Titles,
  MedicationNames,
  PrescriptionResponse,
  toBodyFindingResponse,
  toDiagnosisResponse,
  toEncounterResponse,
  toPrescriptionResponse,
  toVitalsResponse,
} from './encounter.mapper';
import { BodyFinding } from './entities/body-finding.entity';
import { Diagnosis } from './entities/diagnosis.entity';
import { Encounter } from './entities/encounter.entity';
import { PrescriptionItem } from './entities/prescription-item.entity';
import { Prescription } from './entities/prescription.entity';
import { VitalSigns } from './entities/vital-signs.entity';

// Builds the full visit the API returns: notes + vitals + body map + diagnoses +
// prescriptions + lab orders. Every
// write in a visit answers with it, so the page simply replaces its copy.
@Injectable()
export class EncounterDetailService {
  constructor(private readonly dataSource: DataSource) {}

  async of(
    row: Encounter,
    em: EntityManager = this.dataSource.manager,
  ): Promise<EncounterDetailResponse> {
    const vitals = await em.find(VitalSigns, {
      where: { encounterId: row.id },
      order: { recordedAt: 'DESC', id: 'DESC' },
    });
    // PRIMARY sorts first (enum order), then in the order added
    const diagnoses = await em.find(Diagnosis, {
      where: { encounterId: row.id },
      order: { type: 'ASC', createdAt: 'ASC' },
    });
    const titles = new Map<string, Icd10Titles>();
    const codes = diagnoses.flatMap((d) => (d.icd10Code ? [d.icd10Code] : []));
    if (codes.length > 0) {
      const rows = await em.query<
        {
          code: string;
          title_en: string;
          title_az: string | null;
          title_ru: string | null;
          chapter_no: number | null;
        }[]
      >(
        'SELECT code, title_en, title_az, title_ru, chapter_no FROM icd10_codes WHERE code = ANY($1)',
        [codes],
      );
      for (const r of rows) {
        titles.set(r.code, {
          titleEn: r.title_en,
          titleAz: r.title_az,
          titleRu: r.title_ru,
          chapterNo: r.chapter_no,
        });
      }
    }
    return {
      ...toEncounterResponse(row),
      vitals: vitals.map(toVitalsResponse),
      bodyFindings: (
        await em.find(BodyFinding, {
          where: { encounterId: row.id },
          order: { createdAt: 'ASC', id: 'ASC' },
        })
      ).map(toBodyFindingResponse),
      diagnoses: diagnoses.map((d) =>
        toDiagnosisResponse(
          d,
          d.icd10Code ? titles.get(d.icd10Code) : undefined,
        ),
      ),
      prescriptions: await this.prescriptions(row.id, em),
      labOrders: await toLabOrderResponses(
        em,
        await em.find(LabOrder, {
          where: { encounterId: row.id },
          order: { createdAt: 'DESC', id: 'DESC' },
        }),
      ),
    };
  }

  private async prescriptions(
    encounterId: string,
    em: EntityManager,
  ): Promise<PrescriptionResponse[]> {
    const rows = await em.find(Prescription, {
      where: { encounterId },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    if (rows.length === 0) return [];
    const items = await em.find(PrescriptionItem, {
      where: { prescriptionId: In(rows.map((r) => r.id)) },
      order: { position: 'ASC' },
    });
    const ids = [
      ...new Set(
        items.flatMap((i) => (i.medicationId ? [i.medicationId] : [])),
      ),
    ];
    const names = new Map<string, MedicationNames>();
    if (ids.length > 0) {
      const drugs = await em.find(Medication, {
        select: ['id', 'nameAz', 'nameRu', 'drugClass'],
        where: { id: In(ids) },
      });
      for (const d of drugs) names.set(d.id, d);
    }
    return rows.map((r) =>
      toPrescriptionResponse(
        r,
        items.filter((i) => i.prescriptionId === r.id),
        names,
      ),
    );
  }
}
