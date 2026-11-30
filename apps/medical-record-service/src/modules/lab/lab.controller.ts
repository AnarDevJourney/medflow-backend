import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  CurrentUser,
  RequireAnyPermission,
  RequirePermission,
} from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import {
  CreateLabOrdersDto,
  LabQueueQueryDto,
  LabResultDto,
  LabResultFileDto,
} from './dto/lab-order.dto';
import { LabOrdersService } from './lab-orders.service';
import { LabTestsService } from './lab-tests.service';

// DOC 6.5 / 8.6 — lab tests and orders. Doctors order and cancel in their
// visit; nurses (lab.process) work the queue: collect, enter results.
@ApiTags('lab')
@Controller()
export class LabController {
  constructor(
    private readonly orders: LabOrdersService,
    private readonly tests: LabTestsService,
  ) {}

  @Get('lab-tests')
  @RequireAnyPermission('lab_orders.manage', 'lab.process')
  listTests() {
    return this.tests.list();
  }

  // Answers with the whole visit, like every write in it
  @Post('encounters/:id/lab-orders')
  @RequirePermission('lab_orders.manage')
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateLabOrdersDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.orders.create(id, dto, actor);
  }

  // Declared before :id
  @Get('lab-orders/queue')
  @RequirePermission('lab.process')
  queue(@Query() query: LabQueueQueryDto) {
    return this.orders.queue(query.departmentId);
  }

  @Get('lab-orders/:id')
  @RequireAnyPermission('encounters.read', 'lab.process')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.findOne(id);
  }

  @Patch('lab-orders/:id/collect')
  @RequirePermission('lab.process')
  collect(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.orders.collect(id, actor);
  }

  @Patch('lab-orders/:id/result')
  @RequirePermission('lab.process')
  result(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LabResultDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.orders.result(id, dto, actor);
  }

  @Patch('lab-orders/:id/result-file')
  @RequirePermission('lab.process')
  resultFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LabResultFileDto,
  ) {
    return this.orders.resultFile(id, dto.resultFileId);
  }

  @Patch('lab-orders/:id/cancel')
  @RequirePermission('lab_orders.manage')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.orders.cancel(id, actor);
  }
}
