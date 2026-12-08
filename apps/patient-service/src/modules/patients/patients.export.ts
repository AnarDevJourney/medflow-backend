import { Injectable } from '@nestjs/common';
import type { ExportColumnDef, ExportRow, ExportSource } from '@medflow/common';
import { ListPatientsQueryDto } from './dto/list-patients-query.dto';
import { Patient } from './entities/patient.entity';
import { clinicToday } from './patient.mapper';
import { PatientsService } from './patients.service';

// Full years on the clinic's today ('YYYY-MM-DD' strings)
const ageOn = (dateOfBirth: string, today: string): number => {
  const [by, bm, bd] = dateOfBirth.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
};

// 'AB_NEG' → 'AB−' (the same label in every language)
const bloodType = (value: string | null): string | null =>
  value ? value.replace('_POS', '+').replace('_NEG', '−') : null;

// Export of the patients table: the same query as GET /patients
@Injectable()
export class PatientsExportSource implements ExportSource<
  ListPatientsQueryDto,
  Patient
> {
  readonly resource = 'patients';
  readonly queryDto = ListPatientsQueryDto;
  readonly idColumn = 'patient.id';
  readonly columns: readonly ExportColumnDef[] = [
    { key: 'name', type: 'text' },
    { key: 'firstName', type: 'text' },
    { key: 'lastName', type: 'text' },
    { key: 'fatherName', type: 'text' },
    { key: 'mrn', type: 'text' },
    { key: 'age', type: 'integer' },
    { key: 'dateOfBirth', type: 'date' },
    { key: 'gender', type: 'enum' },
    { key: 'phone', type: 'text' },
    { key: 'finCode', type: 'text' },
    { key: 'bloodType', type: 'text' },
    { key: 'email', type: 'text' },
    { key: 'address', type: 'text' },
    { key: 'emergencyContactName', type: 'text' },
    { key: 'emergencyContactPhone', type: 'text' },
    { key: 'status', type: 'enum' },
    { key: 'createdAt', type: 'datetime' },
  ];

  private today = clinicToday();

  constructor(private readonly patients: PatientsService) {}

  build(query: ListPatientsQueryDto) {
    this.today = clinicToday();
    return this.patients.listQuery(query);
  }

  toRow(p: Patient): ExportRow {
    return {
      name: `${p.firstName} ${p.lastName}`,
      firstName: p.firstName,
      lastName: p.lastName,
      fatherName: p.fatherName,
      mrn: p.mrn,
      age: ageOn(p.dateOfBirth, this.today),
      dateOfBirth: p.dateOfBirth,
      gender: p.gender,
      phone: p.phone,
      finCode: p.finCode,
      bloodType: bloodType(p.bloodType),
      email: p.email,
      address: p.address,
      emergencyContactName: p.emergencyContactName,
      emergencyContactPhone: p.emergencyContactPhone,
      status: p.isActive ? 'ACTIVE' : 'INACTIVE',
      createdAt: p.createdAt.toISOString(),
    };
  }
}
