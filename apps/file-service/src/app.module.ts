import { Module } from '@nestjs/common';
import { join } from 'node:path';
import { createConfigModule, HealthModule, RedisModule } from '@medflow/common';
import { Topics } from '@medflow/contracts';
import { DatabaseModule } from '@medflow/database';
import { KafkaModule, OutboxModule } from '@medflow/kafka';
import { envValidationSchema } from './config/env.validation';
import { FilesModule } from './modules/files/files.module';
import { StorageModule } from './modules/storage/storage.module';

@Module({
  imports: [
    createConfigModule('file-service', envValidationSchema),
    DatabaseModule.forRoot({
      migrations: [join(__dirname, 'database/migrations/*.js')],
    }),
    RedisModule,
    KafkaModule.forRoot({ serviceName: 'file-service' }),
    OutboxModule.forRoot({ topic: Topics.FILE }),
    HealthModule,
    StorageModule,
    FilesModule,
  ],
})
export class AppModule {}
