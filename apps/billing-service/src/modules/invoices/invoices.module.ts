import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RecordEventsConsumer } from '../../consumers/record-events.consumer';
import { ServiceCatalogItem } from '../catalog/entities/service-catalog-item.entity';
import { InvoiceItem } from './entities/invoice-item.entity';
import { Invoice } from './entities/invoice.entity';
import { Payment } from './entities/payment.entity';
import { InvoiceFactoryService } from './invoice-factory.service';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';
import { PaymentsService } from './payments.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Invoice,
      InvoiceItem,
      Payment,
      ServiceCatalogItem,
    ]),
  ],
  controllers: [InvoicesController],
  providers: [
    InvoicesService,
    PaymentsService,
    InvoiceFactoryService,
    RecordEventsConsumer,
  ],
  exports: [InvoicesService],
})
export class InvoicesModule {}
