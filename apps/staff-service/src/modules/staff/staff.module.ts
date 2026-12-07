import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StaffMember } from './entities/staff-member.entity';
import { InternalStaffController } from './internal-staff.controller';
import { StaffSyncService } from './staff-sync.service';
import { StaffController } from './staff.controller';
import { StaffStatsService } from './staff-stats.service';
import { StaffService } from './staff.service';

@Module({
  imports: [TypeOrmModule.forFeature([StaffMember])],
  controllers: [StaffController, InternalStaffController],
  providers: [StaffService, StaffSyncService, StaffStatsService],
  exports: [StaffSyncService],
})
export class StaffModule {}
