import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In, MoreThanOrEqual } from 'typeorm';
import { AppException, ErrorCode } from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import { RecordEvents } from '@medflow/contracts';
import type { LabOrderPayload } from '@medflow/contracts';
import { OutboxService } from '@medflow/kafka';
import {
  AGGREGATE,
  assertDoctor,
  lockedOpenOwn,
  notFound,
  toEncounterRef,
} from '../encounters/encounter-access';
import { FileClient } from '../../clients/file.client';
import { EncounterDetailService } from '../encounters/encounter-detail.service';
import { EncounterDetailResponse } from '../encounters/encounter.mapper';
import {
  Encounter,
  EncounterStatus,
} from '../encounters/entities/encounter.entity';
import { CreateLabOrdersDto, LabResultDto } from './dto/lab-order.dto';
import {
  LabOrder,
  LabOrderStatus,
  LabPriority,
} from './entities/lab-order.entity';
import { LabResultValue, ResultFlag } from './entities/lab-result-value.entity';
import { LabTestParameter } from './entities/lab-test-parameter.entity';
import { LabTestType } from './entities/lab-test-type.entity';
import { LabOrderResponse, toLabOrderResponses } from './lab.mapper';

type LabEvent =
  | typeof RecordEvents.LAB_ORDER_CREATED
  | typeof RecordEvents.LAB_ORDER_SAMPLE_COLLECTED
  | typeof RecordEvents.LAB_ORDER_COMPLETED
  | typeof RecordEvents.LAB_ORDER_CANCELLED;

export interface LabQueueResponse {
  ordered: LabOrderResponse[];
  collected: LabOrderResponse[];
  // completed since the start of today (clinic time), newest first
  completedToday: LabOrderResponse[];
}

const invalidStatus = (status: LabOrderStatus, action: string) =>
  new AppException(
    HttpStatus.CONFLICT,
    ErrorCode.INVALID_STATUS,
    `Cannot ${action} an order that is ${status}`,
    { status },
  );

const validation = (message: string, field: string) =>
  new AppException(
    HttpStatus.BAD_REQUEST,
    ErrorCode.VALIDATION_ERROR,
    message,
    {
      field,
    },
  );

// The start of today in Asia/Baku (UTC+4, no daylight saving)
function clinicDayStart(now = new Date()): Date {
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Baku',
  }).format(now);
  return new Date(`${day}T00:00:00+04:00`);
}

// LOW / HIGH against the range (null = no limit on that side)
export function flagOf(
  value: number,
  low: number | null,
  high: number | null,
): ResultFlag | null {
  if (low !== null && value < low) return 'LOW';
  if (high !== null && value > high) return 'HIGH';
  return null;
}

// DOC 6.5 — the lab order lifecycle. The visit's doctor orders and cancels
// (while ORDERED and the visit is open — billing never charges a cancelled
// test); nurses collect the sample and enter the result, also after the
// visit is closed. Every change is an event: the nurses' queue and the
// doctor's notifications follow them.
@Injectable()
export class LabOrdersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly detail: EncounterDetailService,
    private readonly files: FileClient,
  ) {}

  async create(
    encounterId: string,
    dto: CreateLabOrdersDto,
    actor: CurrentUserData,
  ): Promise<EncounterDetailResponse> {
    return this.dataSource.transaction(async (em) => {
      const encounter = await lockedOpenOwn(
        em,
        encounterId,
        actor,
        'order tests in',
      );
      const tests = await em.findBy(LabTestType, { code: In(dto.testCodes) });
      const byCode = new Map(tests.map((t) => [t.code, t]));
      dto.testCodes.forEach((code, i) => {
        const test = byCode.get(code);
        if (!test) throw validation('Unknown lab test', `testCodes.${i}`);
        if (!test.isActive) {
          throw new AppException(
            HttpStatus.UNPROCESSABLE_ENTITY,
            ErrorCode.BUSINESS_RULE,
            'This lab test is not offered any more',
            { reason: 'TEST_INACTIVE', field: `testCodes.${i}` },
          );
        }
      });
      // The same test twice in one visit (not cancelled) is a mistake
      const taken = await em.findBy(LabOrder, {
        encounterId: encounter.id,
        testCode: In(dto.testCodes),
        status: In([
          LabOrderStatus.ORDERED,
          LabOrderStatus.SAMPLE_COLLECTED,
          LabOrderStatus.COMPLETED,
        ]),
      });
      if (taken.length > 0) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.CONFLICT,
          'This test is already ordered in the visit',
          {
            field: `testCodes.${dto.testCodes.indexOf(taken[0].testCode)}`,
            testCode: taken[0].testCode,
          },
        );
      }

      for (const code of dto.testCodes) {
        const test = byCode.get(code)!;
        const order = await em.save(
          em.create(LabOrder, {
            encounterId: encounter.id,
            patientId: encounter.patientId,
            patientName: encounter.patientName,
            patientMrn: encounter.patientMrn,
            departmentId: encounter.departmentId,
            orderedBy: actor.id,
            orderedByName: encounter.doctorName,
            testCode: test.code,
            testName: test.name,
            priority: dto.priority ?? LabPriority.ROUTINE,
            clinicalNotes: dto.clinicalNotes ?? null,
          }),
        );
        await this.event(
          em,
          RecordEvents.LAB_ORDER_CREATED,
          encounter,
          order,
          actor,
        );
      }
      return this.detail.of(encounter, em);
    });
  }

  // The doctor takes an order back before the sample is taken, while the
  // visit is open (the closed visit's invoice already lists its tests)
  async cancel(id: string, actor: CurrentUserData): Promise<LabOrderResponse> {
    return this.dataSource.transaction(async (em) => {
      const order = await this.locked(em, id);
      assertDoctor(order.orderedBy, actor, 'cancel this lab order');
      const encounter = await em.findOne(Encounter, {
        where: { id: order.encounterId },
        lock: { mode: 'pessimistic_read' },
      });
      if (!encounter) throw notFound();
      if (encounter.status !== EncounterStatus.OPEN) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.INVALID_STATUS,
          'Cannot cancel a lab order of a closed visit',
          { status: encounter.status, reason: 'VISIT_CLOSED' },
        );
      }
      if (order.status !== LabOrderStatus.ORDERED)
        throw invalidStatus(order.status, 'cancel');
      order.status = LabOrderStatus.CANCELLED;
      order.cancelledAt = new Date();
      order.cancelledBy = actor.id;
      order.cancelledByName = actor.name;
      const saved = await em.save(order);
      await this.event(
        em,
        RecordEvents.LAB_ORDER_CANCELLED,
        encounter,
        saved,
        actor,
      );
      return this.one(em, saved);
    });
  }

  async collect(id: string, actor: CurrentUserData): Promise<LabOrderResponse> {
    return this.dataSource.transaction(async (em) => {
      const order = await this.locked(em, id);
      if (order.status !== LabOrderStatus.ORDERED) {
        throw invalidStatus(order.status, 'collect the sample of');
      }
      order.status = LabOrderStatus.SAMPLE_COLLECTED;
      order.sampleCollectedAt = new Date();
      order.sampleCollectedBy = actor.id;
      order.sampleCollectedByName = actor.name;
      const saved = await em.save(order);
      await this.event(
        em,
        RecordEvents.LAB_ORDER_SAMPLE_COLLECTED,
        await this.encounterOf(em, saved),
        saved,
        actor,
      );
      return this.one(em, saved);
    });
  }

  // Values are checked against the test's parameters and flagged against
  // their ranges (kept with the value). A text-only test needs the summary.
  async result(
    id: string,
    dto: LabResultDto,
    actor: CurrentUserData,
  ): Promise<LabOrderResponse> {
    // the report file is checked before the transaction (HTTP call)
    if (dto.resultFileId)
      await this.files.assertLabReport(dto.resultFileId, id);
    return this.dataSource.transaction(async (em) => {
      const order = await this.locked(em, id);
      if (order.status !== LabOrderStatus.SAMPLE_COLLECTED) {
        throw invalidStatus(order.status, 'enter the result of');
      }
      const params = await em.find(LabTestParameter, {
        where: { testCode: order.testCode },
        order: { position: 'ASC' },
      });
      const values = dto.values ?? [];
      const rows: Partial<LabResultValue>[] = [];
      if (params.length === 0) {
        if (values.length > 0)
          throw validation('This test is reported as text', 'values');
        if (!dto.resultSummary)
          throw validation('Write the result', 'resultSummary');
      } else {
        const given = new Map<string, number>();
        values.forEach((v, i) => {
          const code = v.parameterCode.trim().toUpperCase();
          if (!params.some((p) => p.code === code)) {
            throw validation(
              'Unknown parameter for this test',
              `values.${i}.parameterCode`,
            );
          }
          if (given.has(code)) {
            throw validation(
              'This parameter is given twice',
              `values.${i}.parameterCode`,
            );
          }
          given.set(code, v.value);
        });
        const missing = params.find((p) => !given.has(p.code));
        if (missing) {
          throw new AppException(
            HttpStatus.BAD_REQUEST,
            ErrorCode.VALIDATION_ERROR,
            `Enter the value of ${missing.code}`,
            { field: 'values', parameterCode: missing.code },
          );
        }
        params.forEach((p, position) => {
          const factor = 10 ** p.decimals;
          const value = Math.round(given.get(p.code)! * factor) / factor;
          rows.push({
            labOrderId: order.id,
            parameterCode: p.code,
            nameEn: p.nameEn,
            value,
            unit: p.unit,
            refLow: p.refLow,
            refHigh: p.refHigh,
            flag: flagOf(value, p.refLow, p.refHigh),
            position,
          });
        });
        await em.insert(LabResultValue, rows);
      }

      order.status = LabOrderStatus.COMPLETED;
      order.resultSummary = dto.resultSummary ?? null;
      order.resultFileId = dto.resultFileId ?? null;
      order.resultValue =
        params.length === 1 ? rows[0].value!.toFixed(params[0].decimals) : null;
      order.isAbnormal = dto.isAbnormal ?? rows.some((r) => r.flag !== null);
      order.completedAt = new Date();
      order.completedBy = actor.id;
      order.completedByName = actor.name;
      const saved = await em.save(order);
      await this.event(
        em,
        RecordEvents.LAB_ORDER_COMPLETED,
        await this.encounterOf(em, saved),
        saved,
        actor,
      );
      return this.one(em, saved);
    });
  }

  // Attach, replace or remove the analyser report of a COMPLETED order (it
  // often arrives after the values). The result itself stays as entered,
  // so no event; the old file stays in file-service (the nurse may delete it).
  async resultFile(
    id: string,
    fileId: string | null,
  ): Promise<LabOrderResponse> {
    if (fileId) await this.files.assertLabReport(fileId, id);
    return this.dataSource.transaction(async (em) => {
      const order = await this.locked(em, id);
      if (order.status !== LabOrderStatus.COMPLETED) {
        throw invalidStatus(order.status, 'attach a report to');
      }
      order.resultFileId = fileId;
      const saved = await em.save(order);
      return this.one(em, saved);
    });
  }

  // The nurses' board: waiting for a sample, waiting for a result (URGENT
  // first, then oldest first) and what was finished today
  async queue(departmentId: string | undefined): Promise<LabQueueResponse> {
    const em = this.dataSource.manager;
    const dept = departmentId ? { departmentId } : {};
    const active = await em.find(LabOrder, {
      where: [
        { ...dept, status: LabOrderStatus.ORDERED },
        { ...dept, status: LabOrderStatus.SAMPLE_COLLECTED },
      ],
      // enum order: ROUTINE < URGENT
      order: { priority: 'DESC', createdAt: 'ASC' },
    });
    const done = await em.find(LabOrder, {
      where: {
        ...dept,
        status: LabOrderStatus.COMPLETED,
        completedAt: MoreThanOrEqual(clinicDayStart()),
      },
      order: { completedAt: 'DESC' },
      take: 50,
    });
    const of = (status: LabOrderStatus) =>
      toLabOrderResponses(
        em,
        active.filter((o) => o.status === status),
      );
    return {
      ordered: await of(LabOrderStatus.ORDERED),
      collected: await of(LabOrderStatus.SAMPLE_COLLECTED),
      completedToday: await toLabOrderResponses(em, done),
    };
  }

  async findOne(id: string): Promise<LabOrderResponse> {
    const em = this.dataSource.manager;
    const order = await em.findOneBy(LabOrder, { id });
    if (!order) throw notFound('Lab order');
    return this.one(em, order);
  }

  private async locked(em: EntityManager, id: string): Promise<LabOrder> {
    const order = await em.findOne(LabOrder, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) throw notFound('Lab order');
    return order;
  }

  private async encounterOf(
    em: EntityManager,
    order: LabOrder,
  ): Promise<Encounter> {
    const encounter = await em.findOneBy(Encounter, { id: order.encounterId });
    if (!encounter) throw notFound();
    return encounter;
  }

  private async one(
    em: EntityManager,
    order: LabOrder,
  ): Promise<LabOrderResponse> {
    const [response] = await toLabOrderResponses(em, [order]);
    return response;
  }

  private event(
    em: EntityManager,
    eventType: LabEvent,
    encounter: Encounter,
    order: LabOrder,
    actor: CurrentUserData,
  ) {
    const payload: LabOrderPayload = {
      ...toEncounterRef(encounter),
      labOrderId: order.id,
      testCode: order.testCode,
      testName: order.testName,
      priority: order.priority,
      departmentId: order.departmentId,
    };
    return this.outbox.add(em, {
      eventType,
      aggregateType: AGGREGATE,
      aggregateId: encounter.id,
      actor,
      payload:
        eventType === RecordEvents.LAB_ORDER_COMPLETED
          ? {
              ...payload,
              isAbnormal: order.isAbnormal ?? false,
              completedAt: order.completedAt!.toISOString(),
            }
          : payload,
    });
  }
}
