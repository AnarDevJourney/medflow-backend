import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { internalGet } from '@medflow/common';

interface ServiceRef {
  name: string;
  label: string;
  baseUrl: string;
  key: string;
}

// patient-service GET /internal/patients/:id/summary
export interface PatientSummary {
  id: string;
  mrn: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
}

// medical-record-service GET /internal/lab-orders/:id
export interface LabOrderSummary {
  id: string;
  encounterId: string;
  patientId: string;
  patientName: string;
  patientMrn: string;
  departmentId: string;
  status: 'ORDERED' | 'SAMPLE_COLLECTED' | 'COMPLETED' | 'CANCELLED';
}

// Who a file is attached to: the patient or the lab order must exist
// before an upload is allowed; the patient of a lab result comes from the
// order (never from the client). Unreachable service → 503.
@Injectable()
export class OwnersClient {
  private readonly logger = new Logger(OwnersClient.name);
  private readonly patient: ServiceRef;
  private readonly record: ServiceRef;

  constructor(config: ConfigService) {
    const key = config.getOrThrow<string>('INTERNAL_API_KEY');
    const url = (name: string) =>
      config.getOrThrow<string>(name).replace(/\/+$/, '');
    this.patient = {
      name: 'patient-service',
      label: 'Patient service',
      baseUrl: url('PATIENT_SERVICE_URL'),
      key,
    };
    this.record = {
      name: 'medical-record-service',
      label: 'Medical record service',
      baseUrl: url('RECORD_SERVICE_URL'),
      key,
    };
  }

  patientSummary(id: string): Promise<PatientSummary | null> {
    return internalGet<PatientSummary>(
      this.logger,
      this.patient,
      `/internal/patients/${encodeURIComponent(id)}/summary`,
    );
  }

  labOrder(id: string): Promise<LabOrderSummary | null> {
    return internalGet<LabOrderSummary>(
      this.logger,
      this.record,
      `/internal/lab-orders/${encodeURIComponent(id)}`,
    );
  }
}
