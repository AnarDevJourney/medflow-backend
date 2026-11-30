import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException, ErrorCode, internalGet } from '@medflow/common';
import { AuthConfigService } from '../../config/auth-config.service';

// file-service GET /internal/files/:id
interface InternalFile {
  category: 'LAB_RESULT' | 'PATIENT_DOCUMENT' | 'AVATAR';
  ownerType: 'PATIENT' | 'LAB_ORDER' | 'USER';
  ownerId: string;
  usable: boolean;
}

// PATCH /auth/me { avatarFileId }: the file must be the user's own uploaded
// avatar (phase 10). file-service down → 503, the profile is not changed.
@Injectable()
export class FileClient {
  private readonly logger = new Logger(FileClient.name);

  constructor(private readonly config: AuthConfigService) {}

  async assertOwnAvatar(fileId: string, userId: string): Promise<void> {
    const file = await internalGet<InternalFile>(
      this.logger,
      {
        name: 'file-service',
        label: 'File service',
        baseUrl: this.config.fileServiceUrl,
        key: this.config.internalApiKey,
      },
      `/internal/files/${encodeURIComponent(fileId)}`,
    );
    const ok =
      file !== null &&
      file.usable &&
      file.category === 'AVATAR' &&
      file.ownerType === 'USER' &&
      file.ownerId === userId;
    if (!ok) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'This file is not your uploaded photo',
        [{ field: 'avatarFileId', errors: ['Upload the photo again'] }],
      );
    }
  }
}
