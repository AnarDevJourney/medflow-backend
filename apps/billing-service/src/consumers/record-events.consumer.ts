import { Injectable } from '@nestjs/common';
import { Topics } from '@medflow/contracts';
import { BaseConsumer, EventHandlers } from '@medflow/kafka';
import { InvoiceFactoryService } from '../modules/invoices/invoice-factory.service';

// record.events → billing (DOC 6.6): a closed visit becomes a DRAFT
// invoice. Runs in the base class's transaction with the processed_events
// row (a redelivered event is skipped).
@Injectable()
export class RecordEventsConsumer extends BaseConsumer {
  protected readonly topic = Topics.RECORD;
  protected readonly handlers: EventHandlers = {
    'encounter.closed': (event, em) =>
      this.factory.fromEncounter(event.payload, em),
  };

  constructor(private readonly factory: InvoiceFactoryService) {
    super();
  }
}
