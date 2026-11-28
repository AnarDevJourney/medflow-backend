import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, Matches } from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// GET /records/stats/top-diagnoses — clinic days, both included.
// Default: the last 30 days.
export class TopDiagnosesQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @Matches(DAY, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Matches(DAY, { message: 'to must be YYYY-MM-DD' })
  to?: string;
}

// GET /records/stats/lab
export class LabStatsQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Without it: every department',
  })
  @IsOptional()
  @IsUUID()
  departmentId?: string;
}
