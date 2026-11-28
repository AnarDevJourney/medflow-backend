import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import type { CatalogueDrug } from './allergy-check';
import { Medication } from './entities/medication.entity';
import { MedicationResponse, toMedicationResponse } from './medication.mapper';

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

// The medication catalogue. Search matches every name and brand, folded
// like ICD-10 ("amoksisillin", "augmentin", "амокс"), typos by similarity.
@Injectable()
export class MedicationsService {
  constructor(
    @InjectRepository(Medication)
    private readonly repo: Repository<Medication>,
  ) {}

  // Active drugs: a name starting with the text first, then a word of
  // any name or brand, then anywhere, then similar words. Top 20.
  async search(text: string | undefined): Promise<MedicationResponse[]> {
    const q = (text ?? '').trim();
    if (!q) return [];
    const rows = await this.repo.query<{ id: string }[]>(
      `SELECT m.id FROM medications m,
         (SELECT icd10_fold($1) AS folded, icd10_fold($2) AS pattern) q
       WHERE m.is_active AND (
         m.search_text LIKE '%' || q.pattern || '%'
         OR word_similarity(q.folded, m.search_text) > 0.3)
       ORDER BY (m.search_text LIKE q.pattern || '%') DESC,
         (' ' || m.search_text LIKE '% ' || q.pattern || '%') DESC,
         (m.search_text LIKE '%' || q.pattern || '%') DESC,
         word_similarity(q.folded, m.search_text) DESC, m.name, m.form
       LIMIT 20`,
      [q, escapeLike(q)],
    );
    return this.inOrder(rows.map((r) => r.id));
  }

  // What this doctor prescribed most in the last year (still active)
  async frequent(
    doctorId: string,
  ): Promise<(MedicationResponse & { uses: number })[]> {
    const rows = await this.repo.query<{ id: string; uses: number }[]>(
      `SELECT m.id, f.uses FROM (
         SELECT i.medication_id, count(*)::int AS uses
         FROM prescription_items i JOIN prescriptions p ON p.id = i.prescription_id
         WHERE p.doctor_id = $1 AND p.status <> 'CANCELLED'
           AND i.medication_id IS NOT NULL
           AND p.created_at > now() - interval '365 days'
         GROUP BY i.medication_id
       ) f JOIN medications m ON m.id = f.medication_id
       WHERE m.is_active
       ORDER BY f.uses DESC, m.name LIMIT 8`,
      [doctorId],
    );
    const uses = new Map(rows.map((r) => [r.id, r.uses]));
    const list = await this.inOrder(rows.map((r) => r.id));
    return list.map((m) => ({ ...m, uses: uses.get(m.id) ?? 0 }));
  }

  findByIds(ids: string[], em?: EntityManager): Promise<Medication[]> {
    if (ids.length === 0) return Promise.resolve([]);
    const repo = em ? em.getRepository(Medication) : this.repo;
    return repo.findBy({ id: In(ids) });
  }

  // The whole list for the allergy check (a few hundred rows): an allergy
  // or a hand-typed line may name any drug, switched off ones too
  async allergyCatalogue(): Promise<CatalogueDrug[]> {
    const rows = await this.repo.find({
      select: ['id', 'name', 'nameAz', 'nameRu', 'brandNames', 'allergyGroups'],
    });
    return rows;
  }

  private async inOrder(ids: string[]): Promise<MedicationResponse[]> {
    const byId = new Map(
      (await this.findByIds(ids)).map((m) => [m.id, m] as const),
    );
    return ids.flatMap((id) => {
      const m = byId.get(id);
      return m ? [toMedicationResponse(m)] : [];
    });
  }
}
