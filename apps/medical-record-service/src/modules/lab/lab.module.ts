import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileClient } from '../../clients/file.client';
import { EncountersModule } from '../encounters/encounters.module';
import { LabOrder } from './entities/lab-order.entity';
import { LabResultValue } from './entities/lab-result-value.entity';
import { LabTestParameter } from './entities/lab-test-parameter.entity';
import { LabTestType } from './entities/lab-test-type.entity';
import { InternalLabOrdersController } from './internal-lab-orders.controller';
import { LabController } from './lab.controller';
import { LabOrdersService } from './lab-orders.service';
import { LabTestsService } from './lab-tests.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      LabTestType,
      LabTestParameter,
      LabOrder,
      LabResultValue,
    ]),
    EncountersModule,
  ],
  controllers: [LabController, InternalLabOrdersController],
  providers: [LabOrdersService, LabTestsService, FileClient],
})
export class LabModule {}
