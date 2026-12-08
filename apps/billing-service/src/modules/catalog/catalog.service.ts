import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  QueryFailedError,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { AppException, ErrorCode, likePattern } from '@medflow/common';
import type { CurrentUserData } from '@medflow/common';
import { BillingEvents, serviceAggregateId } from '@medflow/contracts';
import type { ServiceCatalogPayload } from '@medflow/contracts';
import { OutboxService } from '@medflow/kafka';
import { categoryOf, FALLBACK_CODES } from './catalog.rules';
import { ServiceResponse, toServiceResponse } from './catalog.mapper';
import {
  CatalogQueryDto,
  CreateServiceDto,
  UpdateServiceDto,
} from './dto/catalog.dto';
import { ServiceCatalogItem } from './entities/service-catalog-item.entity';

type Field = ServiceCatalogPayload['changedFields'][number];
const AGGREGATE = 'SERVICE';
const ORDER: Record<string, number> = {
  CONSULTATION: 0,
  LAB_TEST: 1,
  OTHER: 2,
};
const money = (n: number | string) => Number(n).toFixed(2);

// DOC 8.7 — the price list (admins, accountants). Codes are never renamed
// or deleted (invoices reference them); a service that is no longer
// offered is switched off. Every change is an event (who changed which
// price) — prices are not clinical data.
@Injectable()
export class CatalogService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    @InjectRepository(ServiceCatalogItem)
    private readonly repo: Repository<ServiceCatalogItem>,
  ) {}

  // Consultations, then lab tests, then the rest; by code
  async list(query: CatalogQueryDto): Promise<ServiceResponse[]> {
    const rows = await this.listQuery(query).getMany();
    return rows.map(toServiceResponse);
  }

  // Consultations → lab tests → other, then by code. The price list
  // export (PricesExportSource) streams this same query.
  listQuery(query: CatalogQueryDto): SelectQueryBuilder<ServiceCatalogItem> {
    const qb = this.repo.createQueryBuilder('s');
    if (query.search) {
      qb.andWhere(
        `(s.code ILIKE :q OR s.name ILIKE :q OR s.name_az ILIKE :q OR s.name_ru ILIKE :q)`,
        { q: likePattern(query.search) },
      );
    }
    if (query.category)
      qb.andWhere('s.category = :category', { category: query.category });
    if (query.status === 'active') qb.andWhere('s.is_active');
    if (query.status === 'inactive') qb.andWhere('NOT s.is_active');
    const rank = Object.entries(ORDER)
      .map(([category, n]) => `WHEN '${category}' THEN ${n}`)
      .join(' ');
    return qb
      .orderBy(`CASE s.category ${rank} END`, 'ASC')
      .addOrderBy('s.code COLLATE "C"', 'ASC');
  }

  async create(
    dto: CreateServiceDto,
    actor: CurrentUserData,
  ): Promise<ServiceResponse> {
    try {
      return await this.dataSource.transaction(async (em) => {
        // insert, not save: save would quietly update an existing code
        await em.insert(ServiceCatalogItem, {
          code: dto.code,
          name: dto.name,
          nameAz: dto.nameAz ?? null,
          nameRu: dto.nameRu ?? null,
          category: categoryOf(dto.code),
          price: money(dto.price),
          updatedBy: actor.id,
          updatedByName: actor.name,
        });
        const saved = await em.findOneByOrFail(ServiceCatalogItem, {
          code: dto.code,
        });
        await this.event(
          em,
          BillingEvents.SERVICE_CREATED,
          saved,
          null,
          [],
          actor,
        );
        return toServiceResponse(saved);
      });
    } catch (error) {
      throw toConflict(error);
    }
  }

  async update(
    code: string,
    dto: UpdateServiceDto,
    actor: CurrentUserData,
  ): Promise<ServiceResponse> {
    return this.dataSource.transaction(async (em) => {
      const row = await em.findOne(ServiceCatalogItem, {
        where: { code },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ErrorCode.NOT_FOUND,
          'Service not found',
        );
      }
      if (dto.isActive === false && FALLBACK_CODES.includes(code)) {
        throw new AppException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          ErrorCode.BUSINESS_RULE,
          'Automatic billing falls back to this price — it cannot be switched off',
          { reason: 'FALLBACK_REQUIRED', field: 'isActive' },
        );
      }
      const previousPrice = row.price;
      const changed: Field[] = [];
      if (dto.name !== undefined && dto.name !== row.name) {
        row.name = dto.name;
        changed.push('name');
      }
      if (dto.nameAz !== undefined && dto.nameAz !== row.nameAz) {
        row.nameAz = dto.nameAz;
        changed.push('nameAz');
      }
      if (dto.nameRu !== undefined && dto.nameRu !== row.nameRu) {
        row.nameRu = dto.nameRu;
        changed.push('nameRu');
      }
      if (dto.price !== undefined && money(dto.price) !== money(row.price)) {
        row.price = money(dto.price);
        changed.push('price');
      }
      if (dto.isActive !== undefined && dto.isActive !== row.isActive) {
        row.isActive = dto.isActive;
        changed.push('isActive');
      }
      if (changed.length === 0) return toServiceResponse(row);
      row.updatedBy = actor.id;
      row.updatedByName = actor.name;
      const saved = await em.save(row);
      await this.event(
        em,
        BillingEvents.SERVICE_UPDATED,
        saved,
        changed.includes('price') ? money(previousPrice) : null,
        changed,
        actor,
      );
      return toServiceResponse(saved);
    });
  }

  private event(
    em: EntityManager,
    eventType:
      | typeof BillingEvents.SERVICE_CREATED
      | typeof BillingEvents.SERVICE_UPDATED,
    row: ServiceCatalogItem,
    previousPrice: string | null,
    changedFields: Field[],
    actor: CurrentUserData,
  ) {
    return this.outbox.add(em, {
      eventType,
      aggregateType: AGGREGATE,
      aggregateId: serviceAggregateId(row.code),
      actor,
      payload: {
        code: row.code,
        name: row.name,
        category: row.category,
        price: money(row.price),
        currency: 'AZN',
        isActive: row.isActive,
        previousPrice,
        changedFields,
      },
    });
  }
}

function toConflict(error: unknown): unknown {
  if (error instanceof QueryFailedError) {
    const { code } = error.driverError as { code?: string };
    if (code === '23505') {
      return new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        'A service with this code already exists',
        { field: 'code' },
      );
    }
  }
  return error;
}
