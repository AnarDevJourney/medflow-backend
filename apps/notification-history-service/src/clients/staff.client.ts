import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { internalGet, REDIS_CLIENT, Role } from '@medflow/common';

const TTL_SECONDS = 300;

// staff-service GET /internal/staff: who works where. Events for "the
// nurses of a department" (a new lab order) resolve their recipients here;
// cached 5 min in Redis (DOC 6.7), so a burst of orders asks once.
@Injectable()
export class StaffClient {
  private readonly logger = new Logger(StaffClient.name);
  private readonly service: {
    name: string;
    label: string;
    baseUrl: string;
    key: string;
  };

  constructor(
    config: ConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {
    this.service = {
      name: 'staff-service',
      label: 'Staff service',
      baseUrl: config
        .getOrThrow<string>('STAFF_SERVICE_URL')
        .replace(/\/+$/, ''),
      key: config.getOrThrow<string>('INTERNAL_API_KEY'),
    };
  }

  // User ids of the active staff with that role (in the department)
  async userIds(role: Role, departmentId?: string): Promise<string[]> {
    const key = `notify:staff:${role}:${departmentId ?? 'all'}`;
    try {
      const cached = await this.redis.get(key);
      if (cached !== null) return JSON.parse(cached) as string[];
    } catch (error) {
      this.logger.warn(`Staff cache read failed: ${(error as Error).message}`);
    }
    const list =
      (await internalGet<{ userId: string }[]>(
        this.logger,
        this.service,
        `/internal/staff?role=${role}${departmentId ? `&departmentId=${encodeURIComponent(departmentId)}` : ''}`,
      )) ?? [];
    const ids = list.map((s) => s.userId);
    await this.redis
      .set(key, JSON.stringify(ids), 'EX', TTL_SECONDS)
      .catch((error: Error) =>
        this.logger.warn(`Staff cache write failed: ${error.message}`),
      );
    return ids;
  }
}
