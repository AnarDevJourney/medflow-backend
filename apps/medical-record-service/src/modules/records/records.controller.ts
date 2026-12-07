import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '@medflow/common';
import { LabStatsQueryDto, TopDiagnosesQueryDto } from './dto/records.dto';
import { RecordsService } from './records.service';

// DOC 8.6 — a patient's medical history (records.read: doctors, nurses)
// and the clinical statistics (counts only)
@ApiTags('records')
@Controller('records')
export class RecordsController {
  constructor(private readonly records: RecordsService) {}

  @Get('patients/:patientId/timeline')
  @RequirePermission('records.read')
  timeline(@Param('patientId', ParseUUIDPipe) patientId: string) {
    return this.records.timeline(patientId);
  }

  @Get('patients/:patientId/vitals')
  @RequirePermission('records.read')
  vitals(@Param('patientId', ParseUUIDPipe) patientId: string) {
    return this.records.vitals(patientId);
  }

  @Get('patients/:patientId/lab-results')
  @RequirePermission('records.read')
  labResults(@Param('patientId', ParseUUIDPipe) patientId: string) {
    return this.records.labResults(patientId);
  }

  // 3D phase: the body map over all visits, grouped by place
  @Get('patients/:patientId/body-map')
  @RequirePermission('records.read')
  bodyMap(@Param('patientId', ParseUUIDPipe) patientId: string) {
    return this.records.bodyMap(patientId);
  }

  // Our addition: what the patient is taking now
  @Get('patients/:patientId/medications')
  @RequirePermission('records.read')
  medications(@Param('patientId', ParseUUIDPipe) patientId: string) {
    return this.records.medications(patientId);
  }

  @Get('stats/top-diagnoses')
  @RequirePermission('records.stats')
  topDiagnoses(@Query() query: TopDiagnosesQueryDto) {
    return this.records.topDiagnoses(query.from, query.to);
  }

  @Get('stats/lab')
  @RequirePermission('lab.stats')
  labStats(@Query() query: LabStatsQueryDto) {
    return this.records.labStats(query.departmentId);
  }
}
