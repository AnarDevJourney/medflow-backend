import { FALLBACK_CODES } from './catalog.rules';
import { ServiceCatalogItem } from './entities/service-catalog-item.entity';

export interface ServiceResponse {
  code: string;
  name: string;
  nameAz: string | null;
  nameRu: string | null;
  category: string;
  // exact decimal as text: '12.00'
  price: string;
  currency: 'AZN';
  isActive: boolean;
  // used by automatic billing when nothing more specific exists
  isFallback: boolean;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export const toServiceResponse = (s: ServiceCatalogItem): ServiceResponse => ({
  code: s.code,
  name: s.name,
  nameAz: s.nameAz,
  nameRu: s.nameRu,
  category: s.category,
  price: Number(s.price).toFixed(2),
  currency: 'AZN',
  isActive: s.isActive,
  isFallback: FALLBACK_CODES.includes(s.code),
  updatedByName: s.updatedByName,
  createdAt: s.createdAt.toISOString(),
  updatedAt: s.updatedAt.toISOString(),
});
