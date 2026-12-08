import { Injectable } from '@nestjs/common';
import type {
  CurrentUserData,
  ExportColumnDef,
  ExportRow,
  ExportSource,
} from '@medflow/common';
import { ListStaffQueryDto } from './dto/list-staff-query.dto';
import { StaffMember } from './entities/staff-member.entity';
import { StaffService } from './staff.service';

// Export of the staff table: the same query as GET /staff (a viewer
// without users.read sees active staff only — in the file too). Never the
// bio or the photo.
@Injectable()
export class StaffExportSource implements ExportSource<
  ListStaffQueryDto,
  StaffMember
> {
  readonly resource = 'staff';
  readonly queryDto = ListStaffQueryDto;
  readonly idColumn = 'staff.userId';
  readonly columns: readonly ExportColumnDef[] = [
    { key: 'name', type: 'text' },
    { key: 'firstName', type: 'text' },
    { key: 'lastName', type: 'text' },
    { key: 'email', type: 'text' },
    { key: 'role', type: 'enum' },
    { key: 'department', type: 'text' },
    { key: 'title', type: 'text' },
    { key: 'specialization', type: 'text' },
    { key: 'licenseNumber', type: 'text' },
    { key: 'status', type: 'enum' },
    { key: 'phone', type: 'text' },
    { key: 'hireDate', type: 'date' },
    { key: 'createdAt', type: 'datetime' },
  ];

  constructor(private readonly staff: StaffService) {}

  build(query: ListStaffQueryDto, viewer: CurrentUserData) {
    return this.staff.listQuery(query, viewer);
  }

  toRow(s: StaffMember): ExportRow {
    return {
      name: `${s.firstName} ${s.lastName}`,
      firstName: s.firstName,
      lastName: s.lastName,
      email: s.email,
      role: s.role,
      department: s.department?.name ?? null,
      title: s.title,
      specialization: s.specialization,
      licenseNumber: s.licenseNumber,
      status: s.status,
      phone: s.phone,
      hireDate: s.hireDate,
      createdAt: s.createdAt.toISOString(),
    };
  }
}
