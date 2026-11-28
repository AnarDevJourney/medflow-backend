import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermission } from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import { SearchMedicationsDto } from './dto/medication.dto';
import { MedicationsService } from './medications.service';

// The medication catalogue, for doctors writing prescriptions:
// autocomplete + the drugs they prescribe most
@ApiTags('medications')
@Controller('medications')
export class MedicationsController {
  constructor(private readonly medications: MedicationsService) {}

  @Get()
  @RequirePermission('prescriptions.manage')
  search(@Query() query: SearchMedicationsDto) {
    return this.medications.search(query.search);
  }

  @Get('frequent')
  @RequirePermission('prescriptions.manage')
  frequent(@CurrentUser() actor: CurrentUserData) {
    return this.medications.frequent(actor.id);
  }
}
