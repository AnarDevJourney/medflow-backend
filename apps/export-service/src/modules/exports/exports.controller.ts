import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  CurrentUser,
  type CurrentUserData,
  RequirePermission,
} from '@medflow/common';
import { CreateExportDto, ListExportsQueryDto } from './dto/create-export.dto';
import { ExportsService } from './exports.service';

// Every route needs data.export; creating one also needs the table's own
// read permission (checked in the service, per resource)
@ApiTags('exports')
@Controller('exports')
export class ExportsController {
  constructor(private readonly exports: ExportsService) {}

  // 200 + the file (small) or 202 + the job (big) — see ExportsService.create
  @Post()
  @RequirePermission('data.export')
  create(
    @Body() dto: CreateExportDto,
    @CurrentUser() user: CurrentUserData,
    @Res() res: Response,
  ): Promise<void> {
    return this.exports.create(dto, user, res);
  }

  @Get()
  @RequirePermission('data.export')
  list(
    @Query() query: ListExportsQueryDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.exports.list(query, user);
  }

  // The limits the export dialog shows before anything is sent
  @Get('limits')
  @RequirePermission('data.export')
  limits() {
    return this.exports.limits();
  }

  @Get(':id')
  @RequirePermission('data.export')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.exports.findOne(id, user);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('data.export')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.exports.cancel(id, user);
  }

  @Post(':id/retry')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('data.export')
  retry(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.exports.retry(id, user);
  }

  // { url } — a presigned link valid for EXPORT_DOWNLOAD_URL_TTL_SECONDS
  @Get(':id/download')
  @RequirePermission('data.export')
  download(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.exports.download(id, user);
  }
}
