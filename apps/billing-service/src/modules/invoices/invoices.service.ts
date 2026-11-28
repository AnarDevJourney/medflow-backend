import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppException, ErrorCode } from '@medflow/common';
import { Invoice } from './entities/invoice.entity';
import { InvoiceResponse, toInvoiceResponses } from './invoice.mapper';

// Invoices (9.2: reading; editing, issuing and payments come in 9.3–9.4)
@Injectable()
export class InvoicesService {
  constructor(private readonly dataSource: DataSource) {}

  async findOne(id: string): Promise<InvoiceResponse> {
    const em = this.dataSource.manager;
    const row = await em.findOneBy(Invoice, { id });
    if (!row) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.NOT_FOUND,
        'Invoice not found',
      );
    }
    const [response] = await toInvoiceResponses(em, [row]);
    return response;
  }
}
