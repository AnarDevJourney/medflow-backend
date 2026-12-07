import { Module } from '@nestjs/common';
import { RecordsController } from './records.controller';
import { ClinicalStatsService } from './clinical-stats.service';
import { RecordsService } from './records.service';

@Module({
  controllers: [RecordsController],
  providers: [RecordsService, ClinicalStatsService],
})
export class RecordsModule {}
