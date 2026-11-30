import {
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { InternalFileQueryDto } from './dto/file.dto';
import { FileRecord, FileStatus } from './entities/file.entity';
import { FileJobsService } from './file-jobs.service';
import { toInternalFile } from './file.mapper';

// Service-to-service only (x-internal-key, never routed by the gateway).
// medical-record-service checks a lab result's fileId, auth-service an
// avatarFileId: `usable` = AVAILABLE and not deleted.
@ApiTags('internal')
@Controller('internal')
export class InternalFilesController {
  constructor(
    @InjectRepository(FileRecord)
    private readonly files: Repository<FileRecord>,
    private readonly jobs: FileJobsService,
  ) {}

  @Get('files/:id')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const row = await this.files.findOne({ where: { id } });
    if (!row) throw new NotFoundException('File not found');
    return toInternalFile(row);
  }

  // AVAILABLE, not deleted files of one owner, newest first
  @Get('files')
  async list(@Query() query: InternalFileQueryDto) {
    const rows = await this.files.find({
      where: {
        ownerType: query.ownerType,
        ownerId: query.ownerId,
        status: FileStatus.AVAILABLE,
        deletedAt: IsNull(),
      },
      order: { createdAt: 'DESC' },
      take: 200,
    });
    return rows.map(toInternalFile);
  }

  // Run the cleanup jobs now (e2e scripts / support)
  @Post('jobs/sweep-uploads')
  @HttpCode(200)
  async sweep() {
    return { removed: await this.jobs.sweepAbandonedUploads() };
  }

  @Post('jobs/purge-deleted')
  @HttpCode(200)
  async purge() {
    return { purged: await this.jobs.purgeDeleted() };
  }
}
