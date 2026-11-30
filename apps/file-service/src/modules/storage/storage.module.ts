import { Global, Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { StorageService } from './storage.service';

// MinIO clients (internal + browser-facing signer) for the whole service
@Global()
@Module({
  imports: [TerminusModule],
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
