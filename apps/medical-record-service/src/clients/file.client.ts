import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException, ErrorCode, internalGet } from '@medflow/common';

// file-service GET /internal/files/:id
interface InternalFile {
  id: string;
  category: 'LAB_RESULT' | 'PATIENT_DOCUMENT' | 'AVATAR';
  ownerType: 'PATIENT' | 'LAB_ORDER' | 'USER';
  ownerId: string;
  usable: boolean;
}

// The analyser report of a lab result: the nurse uploads it to file-service
// (category LAB_RESULT, owner = the order) and passes its id with the
// result. Unreachable file-service → 503, the result is not saved unchecked.
@Injectable()
export class FileClient {
  private readonly logger = new Logger(FileClient.name);
  private readonly service: {
    name: string;
    label: string;
    baseUrl: string;
    key: string;
  };

  constructor(config: ConfigService) {
    this.service = {
      name: 'file-service',
      label: 'File service',
      baseUrl: config
        .getOrThrow<string>('FILE_SERVICE_URL')
        .replace(/\/+$/, ''),
      key: config.getOrThrow<string>('INTERNAL_API_KEY'),
    };
  }

  // 400 resultFileId unless it is an uploaded (AVAILABLE, not deleted)
  // LAB_RESULT file of exactly this order
  async assertLabReport(fileId: string, labOrderId: string): Promise<void> {
    const file = await internalGet<InternalFile>(
      this.logger,
      this.service,
      `/internal/files/${encodeURIComponent(fileId)}`,
    );
    const ok =
      file !== null &&
      file.usable &&
      file.category === 'LAB_RESULT' &&
      file.ownerType === 'LAB_ORDER' &&
      file.ownerId === labOrderId;
    if (!ok) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'The report file is not an uploaded file of this lab order',
        [{ field: 'resultFileId', errors: ['Upload the report again'] }],
      );
    }
  }
}
