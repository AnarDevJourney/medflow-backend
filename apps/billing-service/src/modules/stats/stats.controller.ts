import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '@medflow/common';
import { RevenueQueryDto } from './stats.dto';
import { StatsService } from './stats.service';

// DOC 8.7 — revenue (ADMIN, ACCOUNTANT)
@ApiTags('billing')
@Controller('billing')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Get('stats')
  @RequirePermission('billing.stats')
  revenue(@Query() query: RevenueQueryDto) {
    return this.stats.revenue(query.from, query.to);
  }
}
