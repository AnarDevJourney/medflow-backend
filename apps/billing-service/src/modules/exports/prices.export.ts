import { Injectable } from '@nestjs/common';
import type {
  ExportColumnDef,
  ExportRow,
  ExportRowContext,
  ExportSource,
} from '@medflow/common';
import { CatalogService } from '../catalog/catalog.service';
import { CatalogQueryDto } from '../catalog/dto/catalog.dto';
import { ServiceCatalogItem } from '../catalog/entities/service-catalog-item.entity';

// Export of the price list: the same query as GET /service-catalog. The
// name is the one the user sees (their language, English otherwise).
@Injectable()
export class PricesExportSource implements ExportSource<
  CatalogQueryDto,
  ServiceCatalogItem
> {
  readonly resource = 'prices';
  readonly queryDto = CatalogQueryDto;
  readonly idColumn = 's.code';
  readonly columns: readonly ExportColumnDef[] = [
    { key: 'name', type: 'text' },
    { key: 'code', type: 'text' },
    { key: 'nameEn', type: 'text' },
    { key: 'nameAz', type: 'text' },
    { key: 'nameRu', type: 'text' },
    { key: 'category', type: 'enum' },
    { key: 'price', type: 'money' },
    { key: 'status', type: 'enum' },
    { key: 'updatedBy', type: 'text' },
    { key: 'updatedAt', type: 'datetime' },
  ];

  constructor(private readonly catalog: CatalogService) {}

  build(query: CatalogQueryDto) {
    return this.catalog.listQuery(query);
  }

  toRow(s: ServiceCatalogItem, { locale }: ExportRowContext): ExportRow {
    const local =
      locale === 'az' ? s.nameAz : locale === 'ru' ? s.nameRu : null;
    return {
      name: local || s.name,
      code: s.code,
      nameEn: s.name,
      nameAz: s.nameAz,
      nameRu: s.nameRu,
      category: s.category,
      price: Number(s.price).toFixed(2),
      status: s.isActive ? 'ACTIVE' : 'INACTIVE',
      updatedBy: s.updatedByName,
      updatedAt: s.updatedAt.toISOString(),
    };
  }
}
