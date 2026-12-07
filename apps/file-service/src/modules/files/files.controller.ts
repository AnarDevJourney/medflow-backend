import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  Authenticated,
  CurrentUser,
  RequirePermission,
  StatsRangeQueryDto,
} from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import {
  CreateUploadDto,
  DownloadQueryDto,
  FileQueryDto,
  UpdateFileDto,
} from './dto/file.dto';
import { FileStatsService } from './file-stats.service';
import { FilesService } from './files.service';

// DOC 8.8 with presigned POST uploads (user's design, phase 10). Every
// route only needs a signed-in user: the permission depends on the file's
// CATEGORY (patient documents, lab results, own avatar), so the service
// checks it per file — files.upload, files.patient_documents,
// files.lab_results, files.delete_any.
@ApiTags('files')
@Controller('files')
export class FilesController {
  constructor(
    private readonly files: FilesService,
    private readonly statsService: FileStatsService,
  ) {}

  // Step 1: metadata → PENDING file + presigned POST
  @Post()
  @Authenticated()
  create(@Body() dto: CreateUploadDto, @CurrentUser() actor: CurrentUserData) {
    return this.files.createUpload(dto, actor);
  }

  // Step 3: the bytes are in MinIO → verify → AVAILABLE
  @Post(':id/complete')
  @HttpCode(200)
  @Authenticated()
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.files.complete(id, actor);
  }

  @Get()
  @Authenticated()
  list(@Query() query: FileQueryDto, @CurrentUser() actor: CurrentUserData) {
    return this.files.list(query, actor);
  }

  // Dashboard: storage by category / type, uploads per day (before :id)
  @Get('stats')
  @RequirePermission('files.stats')
  stats(@Query() query: StatsRangeQueryDto) {
    return this.statsService.stats(query);
  }

  @Get(':id')
  @Authenticated()
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.files.findOne(id, actor);
  }

  // { url, expiresAt } — a presigned GET valid FILE_DOWNLOAD_URL_TTL_SECONDS
  @Get(':id/download-url')
  @Authenticated()
  downloadUrl(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: DownloadQueryDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.files.downloadUrl(id, query.disposition === 'inline', actor);
  }

  // Same checks, answered with a 302 to the presigned URL — for places that
  // need a plain link (<img src>, <a href>): the cookie authorises the
  // request, the redirect target is short-lived.
  @Get(':id/content')
  @Authenticated()
  async content(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: DownloadQueryDto,
    @CurrentUser() actor: CurrentUserData,
    @Res() res: Response,
  ) {
    const { url } = await this.files.downloadUrl(
      id,
      query.disposition !== 'attachment',
      actor,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.redirect(302, url);
  }

  @Patch(':id')
  @Authenticated()
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFileDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.files.update(id, dto, actor);
  }

  // Cancel a PENDING upload, or soft-delete an AVAILABLE file
  @Delete(':id')
  @HttpCode(204)
  @Authenticated()
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.files.remove(id, actor);
  }
}
