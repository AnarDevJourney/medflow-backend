import {
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LabOrder } from './entities/lab-order.entity';

// Service-to-service only (x-internal-key, never routed by the gateway).
// file-service: a LAB_RESULT file needs an existing, not cancelled order;
// the file's patient comes from here.
@ApiTags('internal')
@Controller('internal/lab-orders')
export class InternalLabOrdersController {
  constructor(
    @InjectRepository(LabOrder) private readonly orders: Repository<LabOrder>,
  ) {}

  @Get(':id')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const o = await this.orders.findOne({ where: { id } });
    if (!o) throw new NotFoundException('Lab order not found');
    return {
      id: o.id,
      encounterId: o.encounterId,
      patientId: o.patientId,
      patientName: o.patientName,
      patientMrn: o.patientMrn,
      departmentId: o.departmentId,
      status: o.status,
    };
  }
}
