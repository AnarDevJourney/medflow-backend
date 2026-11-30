import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OwnersClient } from '../../clients/owners.client';
import { FileRecord } from './entities/file.entity';
import { FileJobsService } from './file-jobs.service';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { InternalFilesController } from './internal-files.controller';

@Module({
  imports: [TypeOrmModule.forFeature([FileRecord])],
  controllers: [FilesController, InternalFilesController],
  providers: [FilesService, FileJobsService, OwnersClient],
})
export class FilesModule {}
