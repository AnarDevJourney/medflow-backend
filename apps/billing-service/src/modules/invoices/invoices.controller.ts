import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '@medflow/common';
import { InvoicesService } from './invoices.service';

// DOC 8.7 — invoices (ADMIN, RECEPTIONIST, ACCOUNTANT read)
@ApiTags('invoices')
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get(':id')
  @RequirePermission('invoices.read')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.findOne(id);
  }
}
