import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AppException, ErrorCode } from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import { RecordEvents } from '@medflow/contracts';
import { OutboxService } from '@medflow/kafka';
import {
  BODY_REGIONS,
  BodySide,
  FindingType,
  MAX_FINDINGS_PER_VISIT,
} from './body-map/body-regions';
import type { BodyRegion } from './body-map/body-regions';
import {
  CreateBodyFindingDto,
  UpdateBodyFindingDto,
} from './dto/body-finding.dto';
import {
  AGGREGATE,
  lockedOpenOwn,
  notFound,
  toEncounterRef,
} from './encounter-access';
import { EncounterDetailService } from './encounter-detail.service';
import { EncounterDetailResponse } from './encounter.mapper';
import { BodyFinding } from './entities/body-finding.entity';
import { Encounter } from './entities/encounter.entity';

const rule = (message: string, reason: string, field: string) =>
  new AppException(
    HttpStatus.UNPROCESSABLE_ENTITY,
    ErrorCode.BUSINESS_RULE,
    message,
    { reason, field },
  );

// 3D phase — the body map of a visit: marks the visit's doctor puts on the
// body model while it is open (same rule as diagnoses). Every write
// answers with the whole visit. Events say only that the map changed.
@Injectable()
export class BodyFindingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly detail: EncounterDetailService,
  ) {}

  async add(
    encounterId: string,
    dto: CreateBodyFindingDto,
    actor: CurrentUserData,
  ): Promise<EncounterDetailResponse> {
    return this.dataSource.transaction(async (em) => {
      const encounter = await lockedOpenOwn(em, encounterId, actor, 'edit');
      assertSide(dto.region, dto.side);
      const painScore = painScoreFor(dto.findingType, dto.painScore ?? null);
      const count = await em.countBy(BodyFinding, {
        encounterId: encounter.id,
      });
      if (count >= MAX_FINDINGS_PER_VISIT) {
        throw rule(
          `A visit holds at most ${MAX_FINDINGS_PER_VISIT} marks`,
          'TOO_MANY_FINDINGS',
          'region',
        );
      }
      const point = dto.point ?? null;
      const saved = await em.save(
        em.create(BodyFinding, {
          encounterId: encounter.id,
          patientId: encounter.patientId,
          region: dto.region,
          side: dto.side,
          surface: dto.surface,
          findingType: dto.findingType,
          severity: dto.severity,
          painScore,
          note: dto.note ?? null,
          pointX: point ? point.x.toFixed(4) : null,
          pointY: point ? point.y.toFixed(4) : null,
          pointZ: point ? point.z.toFixed(4) : null,
          createdBy: actor.id,
        }),
      );
      await this.event(
        em,
        RecordEvents.BODY_FINDING_RECORDED,
        encounter,
        saved,
        actor,
      );
      return this.detail.of(encounter, em);
    });
  }

  // Not an event, like a diagnosis edit: the details are clinical
  async update(
    encounterId: string,
    findingId: string,
    dto: UpdateBodyFindingDto,
    actor: CurrentUserData,
  ): Promise<EncounterDetailResponse> {
    return this.dataSource.transaction(async (em) => {
      const encounter = await lockedOpenOwn(em, encounterId, actor, 'edit');
      const row = await findIn(em, encounter, findingId);
      if (dto.findingType) row.findingType = dto.findingType;
      if (dto.severity) row.severity = dto.severity;
      if (dto.note !== undefined) row.note = dto.note;
      // a type that is no longer pain drops the score
      const score =
        dto.painScore !== undefined
          ? dto.painScore
          : row.findingType === FindingType.PAIN
            ? row.painScore
            : null;
      row.painScore = painScoreFor(row.findingType, score);
      await em.save(row);
      return this.detail.of(encounter, em);
    });
  }

  async remove(
    encounterId: string,
    findingId: string,
    actor: CurrentUserData,
  ): Promise<EncounterDetailResponse> {
    return this.dataSource.transaction(async (em) => {
      const encounter = await lockedOpenOwn(em, encounterId, actor, 'edit');
      const row = await findIn(em, encounter, findingId);
      await em.delete(BodyFinding, { id: row.id });
      await this.event(
        em,
        RecordEvents.BODY_FINDING_REMOVED,
        encounter,
        row,
        actor,
      );
      return this.detail.of(encounter, em);
    });
  }

  private event(
    em: EntityManager,
    eventType:
      | typeof RecordEvents.BODY_FINDING_RECORDED
      | typeof RecordEvents.BODY_FINDING_REMOVED,
    encounter: Encounter,
    row: BodyFinding,
    actor: CurrentUserData,
  ) {
    return this.outbox.add(em, {
      eventType,
      aggregateType: AGGREGATE,
      aggregateId: encounter.id,
      actor,
      payload: { ...toEncounterRef(encounter), findingId: row.id },
    });
  }
}

// A knee is a left or a right knee; the chest may be either or midline
function assertSide(region: BodyRegion, side: BodySide): void {
  if (BODY_REGIONS[region].paired && side === BodySide.MIDLINE) {
    throw rule('Choose the left or the right side', 'SIDE_REQUIRED', 'side');
  }
}

// The 0–10 score belongs to pain only
function painScoreFor(type: FindingType, score: number | null): number | null {
  if (score !== null && type !== FindingType.PAIN) {
    throw rule(
      'A pain score is only for pain',
      'PAIN_SCORE_NOT_PAIN',
      'painScore',
    );
  }
  return score;
}

async function findIn(
  em: EntityManager,
  encounter: Encounter,
  findingId: string,
): Promise<BodyFinding> {
  const row = await em.findOneBy(BodyFinding, {
    id: findingId,
    encounterId: encounter.id,
  });
  if (!row) throw notFound('Finding');
  return row;
}
