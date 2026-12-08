import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  exportSourceProviders,
  InternalExportController,
} from '@medflow/common';
import { StaffMember } from './entities/staff-member.entity';
import { InternalStaffController } from './internal-staff.controller';
import { StaffSyncService } from './staff-sync.service';
import { StaffController } from './staff.controller';
import { StaffExportSource } from './staff.export';
import { StaffStatsService } from './staff-stats.service';
import { StaffService } from './staff.service';

@Module({
  imports: [TypeOrmModule.forFeature([StaffMember])],
  controllers: [
    StaffController,
    InternalStaffController,
    InternalExportController,
  ],
  providers: [
    StaffService,
    StaffSyncService,
    StaffStatsService,
    ...exportSourceProviders(StaffExportSource),
  ],
  exports: [StaffSyncService],
})
export class StaffModule {}
