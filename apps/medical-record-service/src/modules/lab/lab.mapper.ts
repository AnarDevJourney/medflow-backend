import { EntityManager, In } from 'typeorm';
import { LabOrder } from './entities/lab-order.entity';
import { LabResultValue } from './entities/lab-result-value.entity';
import { LabTestParameter } from './entities/lab-test-parameter.entity';
import { LabTestType } from './entities/lab-test-type.entity';

export interface LabParameterResponse {
  code: string;
  nameEn: string;
  nameAz: string | null;
  nameRu: string | null;
  unit: string | null;
  refLow: number | null;
  refHigh: number | null;
  decimals: number;
}

export interface LabTestResponse {
  code: string;
  name: string;
  nameAz: string | null;
  nameRu: string | null;
  category: string;
  sampleType: string;
  turnaroundHours: number;
  // [] = reported as text
  parameters: LabParameterResponse[];
}

export interface LabResultResponse {
  parameterCode: string;
  nameEn: string;
  nameAz: string | null;
  nameRu: string | null;
  value: number;
  unit: string | null;
  refLow: number | null;
  refHigh: number | null;
  decimals: number;
  flag: string | null;
}

export interface LabOrderResponse {
  id: string;
  encounterId: string;
  patientId: string;
  patientName: string;
  patientMrn: string;
  departmentId: string;
  orderedBy: string;
  orderedByName: string;
  testCode: string;
  testName: string;
  testNameAz: string | null;
  testNameRu: string | null;
  sampleType: string | null;
  priority: string;
  status: string;
  clinicalNotes: string | null;
  sampleCollectedAt: string | null;
  sampleCollectedByName: string | null;
  resultSummary: string | null;
  // file-service id of the analyser report (PDF / image), if attached
  resultFileId: string | null;
  isAbnormal: boolean | null;
  completedAt: string | null;
  completedByName: string | null;
  cancelledAt: string | null;
  cancelledByName: string | null;
  createdAt: string;
  // in parameter order; [] until completed (or a text-only test)
  results: LabResultResponse[];
}

export const toParameterResponse = (
  p: LabTestParameter,
): LabParameterResponse => ({
  code: p.code,
  nameEn: p.nameEn,
  nameAz: p.nameAz,
  nameRu: p.nameRu,
  unit: p.unit,
  refLow: p.refLow,
  refHigh: p.refHigh,
  decimals: p.decimals,
});

const iso = (d: Date | null) => d?.toISOString() ?? null;

// Orders with their test names and result values, in the given order
export async function toLabOrderResponses(
  em: EntityManager,
  orders: LabOrder[],
): Promise<LabOrderResponse[]> {
  if (orders.length === 0) return [];
  const codes = [...new Set(orders.map((o) => o.testCode))];
  const [tests, params, values] = await Promise.all([
    em.findBy(LabTestType, { code: In(codes) }),
    em.findBy(LabTestParameter, { testCode: In(codes) }),
    em.find(LabResultValue, {
      where: { labOrderId: In(orders.map((o) => o.id)) },
      order: { position: 'ASC' },
    }),
  ]);
  const testOf = new Map(tests.map((t) => [t.code, t]));
  const paramOf = new Map(params.map((p) => [`${p.testCode}|${p.code}`, p]));
  return orders.map((o) => {
    const test = testOf.get(o.testCode);
    return {
      id: o.id,
      encounterId: o.encounterId,
      patientId: o.patientId,
      patientName: o.patientName,
      patientMrn: o.patientMrn,
      departmentId: o.departmentId,
      orderedBy: o.orderedBy,
      orderedByName: o.orderedByName,
      testCode: o.testCode,
      testName: o.testName,
      testNameAz: test?.nameAz ?? null,
      testNameRu: test?.nameRu ?? null,
      sampleType: test?.sampleType ?? null,
      priority: o.priority,
      status: o.status,
      clinicalNotes: o.clinicalNotes,
      sampleCollectedAt: iso(o.sampleCollectedAt),
      sampleCollectedByName: o.sampleCollectedByName,
      resultSummary: o.resultSummary,
      resultFileId: o.resultFileId,
      isAbnormal: o.isAbnormal,
      completedAt: iso(o.completedAt),
      completedByName: o.completedByName,
      cancelledAt: iso(o.cancelledAt),
      cancelledByName: o.cancelledByName,
      createdAt: o.createdAt.toISOString(),
      results: values
        .filter((v) => v.labOrderId === o.id)
        .map((v) => {
          const p = paramOf.get(`${o.testCode}|${v.parameterCode}`);
          return {
            parameterCode: v.parameterCode,
            nameEn: v.nameEn,
            nameAz: p?.nameAz ?? null,
            nameRu: p?.nameRu ?? null,
            value: v.value,
            unit: v.unit,
            refLow: v.refLow,
            refHigh: v.refHigh,
            decimals: p?.decimals ?? 2,
            flag: v.flag,
          };
        }),
    };
  });
}
