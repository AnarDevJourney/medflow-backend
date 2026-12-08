import { Module } from '@nestjs/common';
import { join } from 'node:path';
import { createConfigModule, HealthModule, RedisModule } from '@medflow/common';
import { Topics } from '@medflow/contracts';
import { DatabaseModule } from '@medflow/database';
import { KafkaModule, OutboxModule } from '@medflow/kafka';
import { envValidationSchema } from './config/env.validation';
import { ExportsModule } from './modules/exports/exports.module';
import { ExportStorageModule } from './modules/storage/export-storage.service';

// Table exports (XLSX / CSV). Reads rows from the owning services' internal
// export API as streams and writes the file straight to the browser
// (small) or to MinIO (big, background job). Publishes export.events.
@Module({
  imports: [
    createConfigModule('export-service', envValidationSchema),
    DatabaseModule.forRoot({
      migrations: [join(__dirname, 'database/migrations/*.js')],
    }),
    RedisModule,
    KafkaModule.forRoot({ serviceName: 'export-service' }),
    OutboxModule.forRoot({ topic: Topics.EXPORT }),
    HealthModule,
    ExportStorageModule,
    ExportsModule,
  ],
})
export class AppModule {}
