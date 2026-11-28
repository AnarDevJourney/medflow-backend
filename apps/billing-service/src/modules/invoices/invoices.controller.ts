import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermission } from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import {
  AddItemDto,
  CancelInvoiceDto,
  DiscountDto,
  InvoiceQueryDto,
  UpdateItemDto,
} from './dto/invoice.dto';
import { CreatePaymentDto } from './dto/payment.dto';
import { InvoicesService } from './invoices.service';
import { PaymentsService } from './payments.service';

// DOC 8.7 — invoices. Reading: ADMIN, RECEPTIONIST, ACCOUNTANT
// (invoices.read); changing a draft, issuing, cancelling: ACCOUNTANT
// (invoices.manage). Every change answers with the whole invoice.
@ApiTags('invoices')
@Controller('invoices')
export class InvoicesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly payments: PaymentsService,
  ) {}

  // Desk or accountant; at most the balance (DOC 6.6 step 6)
  @Post(':id/payments')
  @RequirePermission('payments.create')
  pay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePaymentDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.payments.create(id, dto, actor);
  }

  @Get()
  @RequirePermission('invoices.read')
  list(@Query() query: InvoiceQueryDto) {
    return this.invoices.list(query);
  }

  // Declared before :id
  @Get('counts')
  @RequirePermission('invoices.read')
  counts() {
    return this.invoices.counts();
  }

  @Get(':id')
  @RequirePermission('invoices.read')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.findOne(id);
  }

  @Post(':id/items')
  @RequirePermission('invoices.manage')
  addItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddItemDto) {
    return this.invoices.addItem(id, dto);
  }

  @Patch(':id/items/:itemId')
  @RequirePermission('invoices.manage')
  updateItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateItemDto,
  ) {
    return this.invoices.updateItem(id, itemId, dto);
  }

  @Delete(':id/items/:itemId')
  @RequirePermission('invoices.manage')
  removeItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.invoices.removeItem(id, itemId);
  }

  @Patch(':id/discount')
  @RequirePermission('invoices.manage')
  discount(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DiscountDto) {
    return this.invoices.discount(id, dto);
  }

  @Patch(':id/issue')
  @RequirePermission('invoices.manage')
  issue(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.invoices.issue(id, actor);
  }

  @Patch(':id/cancel')
  @RequirePermission('invoices.manage')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelInvoiceDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.invoices.cancel(id, dto, actor);
  }
}
