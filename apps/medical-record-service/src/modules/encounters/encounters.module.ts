import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppointmentClient } from '../../clients/appointment.client';
import { PatientClient } from '../../clients/patient.client';
import { MedicationsModule } from '../medications/medications.module';
import { BodyFindingsService } from './body-findings.service';
import { ClinicalController } from './clinical.controller';
import { DiagnosesService } from './diagnoses.service';
import { EncounterDetailService } from './encounter-detail.service';
import { EncountersController } from './encounters.controller';
import { EncountersService } from './encounters.service';
import { BodyFinding } from './entities/body-finding.entity';
import { Diagnosis } from './entities/diagnosis.entity';
import { Encounter } from './entities/encounter.entity';
import { PrescriptionItem } from './entities/prescription-item.entity';
import { Prescription } from './entities/prescription.entity';
import { VitalSigns } from './entities/vital-signs.entity';
import { PrescriptionsService } from './prescriptions.service';
import { VitalsService } from './vitals.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Encounter,
      VitalSigns,
      Diagnosis,
      Prescription,
      PrescriptionItem,
      BodyFinding,
    ]),
    MedicationsModule,
  ],
  controllers: [EncountersController, ClinicalController],
  providers: [
    EncountersService,
    EncounterDetailService,
    VitalsService,
    DiagnosesService,
    PrescriptionsService,
    BodyFindingsService,
    AppointmentClient,
    PatientClient,
  ],
  exports: [EncounterDetailService],
})
export class EncountersModule {}
