import { Injectable } from '@nestjs/common';
import type {
  CurrentUserData,
  ExportColumnDef,
  ExportRow,
  ExportSource,
} from '@medflow/common';
import { AppointmentsService } from './appointments.service';
import { ListAppointmentsQueryDto } from './dto/list-appointments-query.dto';
import { Appointment } from './entities/appointment.entity';

const iso = (date: Date | null) => (date ? date.toISOString() : null);

// Export of the appointments table: the same query as GET /appointments,
// including a doctor's "own day by default" rule. Never the visit notes.
@Injectable()
export class AppointmentsExportSource implements ExportSource<
  ListAppointmentsQueryDto,
  Appointment
> {
  readonly resource = 'appointments';
  readonly queryDto = ListAppointmentsQueryDto;
  readonly idColumn = 'a.id';
  readonly columns: readonly ExportColumnDef[] = [
    { key: 'startsAt', type: 'datetime' },
    { key: 'endsAt', type: 'datetime' },
    { key: 'patient', type: 'text' },
    { key: 'mrn', type: 'text' },
    { key: 'phone', type: 'text' },
    { key: 'doctor', type: 'text' },
    { key: 'department', type: 'text' },
    { key: 'type', type: 'enum' },
    { key: 'status', type: 'enum' },
    { key: 'reason', type: 'text' },
    { key: 'checkedInAt', type: 'datetime' },
    { key: 'createdAt', type: 'datetime' },
  ];

  constructor(private readonly appointments: AppointmentsService) {}

  build(query: ListAppointmentsQueryDto, viewer: CurrentUserData) {
    return this.appointments.listQuery(query, viewer);
  }

  toRow(a: Appointment): ExportRow {
    return {
      startsAt: a.startsAt.toISOString(),
      endsAt: a.endsAt.toISOString(),
      patient: a.patientName,
      mrn: a.patientMrn,
      phone: a.patientPhone,
      doctor: a.doctorName,
      department: a.departmentName,
      type: a.type,
      status: a.status,
      reason: a.reason,
      checkedInAt: iso(a.checkedInAt),
      createdAt: a.createdAt.toISOString(),
    };
  }
}
