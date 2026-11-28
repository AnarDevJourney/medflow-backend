import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AppException,
  CurrentUser,
  ErrorCode,
  RequirePermission,
} from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import { SERVICE_CODE } from './catalog.rules';
import { CatalogService } from './catalog.service';
import {
  CatalogQueryDto,
  CreateServiceDto,
  UpdateServiceDto,
} from './dto/catalog.dto';

// DOC 8.7 — the price list (ADMIN, ACCOUNTANT)
@ApiTags('service-catalog')
@Controller('service-catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  @RequirePermission('prices.read')
  list(@Query() query: CatalogQueryDto) {
    return this.catalog.list(query);
  }

  @Post()
  @RequirePermission('prices.manage')
  create(@Body() dto: CreateServiceDto, @CurrentUser() actor: CurrentUserData) {
    return this.catalog.create(dto, actor);
  }

  // Price, names, on/off — old invoices keep their snapshot price
  @Patch(':code')
  @RequirePermission('prices.manage')
  update(
    @Param('code') code: string,
    @Body() dto: UpdateServiceDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    const normalized = code.toUpperCase();
    if (!SERVICE_CODE.test(normalized) || normalized.length > 30) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Invalid code',
        {
          field: 'code',
        },
      );
    }
    return this.catalog.update(normalized, dto, actor);
  }
}
