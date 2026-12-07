import {
  Body,
  Controller,
  Delete,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermission } from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import { BodyFindingsService } from './body-findings.service';
import {
  CreateBodyFindingDto,
  UpdateBodyFindingDto,
} from './dto/body-finding.dto';
import { AddDiagnosisDto, UpdateDiagnosisDto } from './dto/diagnosis.dto';
import { CreatePrescriptionDto } from './dto/prescription.dto';
import { RecordVitalsDto } from './dto/vitals.dto';
import { DiagnosesService } from './diagnoses.service';
import { PrescriptionsService } from './prescriptions.service';
import { VitalsService } from './vitals.service';

// DOC 8.6 — vitals, body map, diagnoses and prescriptions of a visit. Every write answers with the
// whole visit (GET /encounters/:id shape).
@ApiTags('encounters')
@Controller('encounters/:id')
export class ClinicalController {
  constructor(
    private readonly vitals: VitalsService,
    private readonly diagnoses: DiagnosesService,
    private readonly prescriptions: PrescriptionsService,
    private readonly bodyFindings: BodyFindingsService,
  ) {}

  // Body map (3D phase): the visit's doctor, while it is open
  @Post('body-findings')
  @RequirePermission('encounters.manage')
  addBodyFinding(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateBodyFindingDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.bodyFindings.add(id, dto, actor);
  }

  @Patch('body-findings/:findingId')
  @RequirePermission('encounters.manage')
  updateBodyFinding(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('findingId', ParseUUIDPipe) findingId: string,
    @Body() dto: UpdateBodyFindingDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.bodyFindings.update(id, findingId, dto, actor);
  }

  @Delete('body-findings/:findingId')
  @RequirePermission('encounters.manage')
  removeBodyFinding(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('findingId', ParseUUIDPipe) findingId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.bodyFindings.remove(id, findingId, actor);
  }

  // The visit's doctor or a nurse
  @Post('vitals')
  @RequirePermission('vitals.record')
  recordVitals(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordVitalsDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.vitals.record(id, dto, actor);
  }

  @Post('diagnoses')
  @RequirePermission('diagnoses.manage')
  addDiagnosis(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddDiagnosisDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.diagnoses.add(id, dto, actor);
  }

  @Patch('diagnoses/:dxId')
  @RequirePermission('diagnoses.manage')
  updateDiagnosis(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('dxId', ParseUUIDPipe) dxId: string,
    @Body() dto: UpdateDiagnosisDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.diagnoses.update(id, dxId, dto, actor);
  }

  @Delete('diagnoses/:dxId')
  @RequirePermission('diagnoses.manage')
  removeDiagnosis(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('dxId', ParseUUIDPipe) dxId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.diagnoses.remove(id, dxId, actor);
  }

  // 422 ALLERGY_WARNING {matches} until resent with acknowledgeAllergyWarning
  @Post('prescriptions')
  @RequirePermission('prescriptions.manage')
  createPrescription(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePrescriptionDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.prescriptions.create(id, dto, actor);
  }

  @Patch('prescriptions/:rxId/cancel')
  @RequirePermission('prescriptions.manage')
  cancelPrescription(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('rxId', ParseUUIDPipe) rxId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.prescriptions.cancel(id, rxId, actor);
  }
}
