import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExportJob } from './entities/export-job.entity';
import { ExportQueueService } from './export-queue.service';
import { ExportRunner } from './export-runner.service';
import { ExportsController } from './exports.controller';
import { ExportsService } from './exports.service';
import { SourceClient } from './source.client';

@Module({
  imports: [TypeOrmModule.forFeature([ExportJob])],
  controllers: [ExportsController],
  providers: [ExportsService, ExportRunner, ExportQueueService, SourceClient],
})
export class ExportsModule {}
