import { Module } from '@nestjs/common';
import {
  exportSourceProviders,
  InternalExportController,
} from '@medflow/common';
import { CatalogModule } from '../catalog/catalog.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { InvoicesExportSource } from './invoices.export';
import { PricesExportSource } from './prices.export';

// Internal export API of billing-service (export-service only): the
// invoices table and the price list
@Module({
  imports: [InvoicesModule, CatalogModule],
  controllers: [InternalExportController],
  providers: [
    ...exportSourceProviders(InvoicesExportSource, PricesExportSource),
  ],
})
export class ExportsModule {}
