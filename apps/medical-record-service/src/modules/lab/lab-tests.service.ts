import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { LabTestParameter } from './entities/lab-test-parameter.entity';
import { LabTestType } from './entities/lab-test-type.entity';
import { LabTestResponse, toParameterResponse } from './lab.mapper';

// The tests the clinic runs, with what each measures and its ranges
@Injectable()
export class LabTestsService {
  constructor(private readonly dataSource: DataSource) {}

  async list(): Promise<LabTestResponse[]> {
    const em = this.dataSource.manager;
    const [tests, params] = await Promise.all([
      em.find(LabTestType, {
        where: { isActive: true },
        order: { category: 'ASC', name: 'ASC' },
      }),
      em.find(LabTestParameter, { order: { position: 'ASC' } }),
    ]);
    return tests.map((t) => ({
      code: t.code,
      name: t.name,
      nameAz: t.nameAz,
      nameRu: t.nameRu,
      category: t.category,
      sampleType: t.sampleType,
      turnaroundHours: t.turnaroundHours,
      parameters: params
        .filter((p) => p.testCode === t.code)
        .map(toParameterResponse),
    }));
  }
}
