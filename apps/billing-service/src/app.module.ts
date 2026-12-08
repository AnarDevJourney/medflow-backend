import { Module } from '@nestjs/common';
import { join } from 'node:path';
import { createConfigModule, HealthModule, RedisModule } from '@medflow/common';
import { Topics } from '@medflow/contracts';
import { DatabaseModule } from '@medflow/database';
import { KafkaConsumerModule, KafkaModule, OutboxModule } from '@medflow/kafka';
import { envValidationSchema } from './config/env.validation';
import { CatalogModule } from './modules/catalog/catalog.module';
import { ExportsModule } from './modules/exports/exports.module';
import { InvoicesModule } from './modules/invoices/invoices.module';
import { StatsModule } from './modules/stats/stats.module';

@Module({
  imports: [
    createConfigModule('billing-service', envValidationSchema),
    DatabaseModule.forRoot({
      migrations: [join(__dirname, 'database/migrations/*.js')],
    }),
    RedisModule,
    KafkaModule.forRoot({ serviceName: 'billing-service' }),
    OutboxModule.forRoot({ topic: Topics.BILLING }),
    KafkaConsumerModule,
    HealthModule,
    CatalogModule,
    InvoicesModule,
    StatsModule,
    ExportsModule,
  ],
})
export class AppModule {}
