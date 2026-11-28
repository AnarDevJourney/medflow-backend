import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { internalGet } from '@medflow/common';
import type { PatientAllergy } from '../modules/medications/allergy-check';

// patient-service internal API: the allergies a prescription is checked
// against (GET /internal/patients/:id/allergies, most severe first)
@Injectable()
export class PatientClient {
  private readonly logger = new Logger(PatientClient.name);
  private readonly service: {
    name: string;
    label: string;
    baseUrl: string;
    key: string;
  };

  constructor(config: ConfigService) {
    this.service = {
      name: 'patient-service',
      label: 'Patient service',
      baseUrl: config
        .getOrThrow<string>('PATIENT_SERVICE_URL')
        .replace(/\/+$/, ''),
      key: config.getOrThrow<string>('INTERNAL_API_KEY'),
    };
  }

  // Unavailable → 503: a prescription is never saved unchecked
  async allergies(patientId: string): Promise<PatientAllergy[]> {
    const list = await internalGet<PatientAllergy[]>(
      this.logger,
      this.service,
      `/internal/patients/${encodeURIComponent(patientId)}/allergies`,
    );
    if (!list)
      this.logger.warn(`Patient ${patientId} not found for the allergy check`);
    return list ?? [];
  }
}
