import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  Param,
  Post,
  Res,
  type Provider,
  type Type,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { ErrorCode } from '../constants/error-codes';
import { AppException } from '../exceptions/app.exception';
import type { CurrentUserData } from '../interfaces/current-user.interface';
import type { Permission } from '../permissions/permissions';
import { createValidationPipe } from '../pipes/validation.pipe';
import type { ExportCountResult } from './export-contract';
import { InternalExportRequestDto } from './export-request.dto';
import { EXPORT_SOURCES, type ExportSource } from './export-source';
import { streamQueryAsNdjson } from './export-stream';

// Service-to-service only (x-internal-key; /internal is never routed by
// the gateway). export-service calls these with the user's table state.
@ApiTags('internal')
@Controller('internal/exports')
export class InternalExportController {
  private readonly logger = new Logger(InternalExportController.name);
  private readonly validation = createValidationPipe();

  constructor(
    @Inject(EXPORT_SOURCES) private readonly sources: ExportSource[],
  ) {}

  @Post(':resource/count')
  @HttpCode(HttpStatus.OK)
  async count(
    @Param('resource') resource: string,
    @Body() body: InternalExportRequestDto,
  ): Promise<ExportCountResult> {
    const source = this.source(resource);
    const qb = await this.query(source, body);
    if (body.scope === 'selected') {
      qb.andWhere(`${source.idColumn} IN (:...exportIds)`, {
        exportIds: body.ids,
      });
    }
    const total = await qb.getCount();
    const count =
      body.scope === 'page'
        ? Math.max(
            0,
            Math.min(body.limit!, total - (body.page! - 1) * body.limit!),
          )
        : total;
    return { count, columns: [...source.columns] };
  }

  @Post(':resource/rows')
  async rows(
    @Param('resource') resource: string,
    @Body() body: InternalExportRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    const source = this.source(resource);
    const qb = await this.query(source, body);
    if (body.scope === 'selected') {
      qb.andWhere(`${source.idColumn} IN (:...exportIds)`, {
        exportIds: body.ids,
      });
    } else if (body.scope === 'page') {
      qb.offset((body.page! - 1) * body.limit!).limit(body.limit!);
    }
    if (body.scope !== 'page') qb.limit(body.maxRows);

    try {
      const ctx = { locale: body.locale };
      await streamQueryAsNdjson(qb, (row) => source.toRow(row, ctx), res);
    } catch (error) {
      // Before the first byte the error filter answers normally; after it
      // the stream is simply cut (no END line → export-service fails it)
      if (!res.headersSent) throw error;
      const message = (error as Error).message;
      if (!res.writableEnded && !/premature close/i.test(message)) {
        this.logger.error(`Export of ${resource} cut: ${message}`);
      }
      res.destroy();
    }
  }

  private source(resource: string): ExportSource {
    const source = this.sources.find((s) => s.resource === resource);
    if (!source) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.NOT_FOUND,
        `Unknown export resource: ${resource}`,
      );
    }
    return source;
  }

  // The table's filters through the list endpoint's own DTO, exactly as if
  // they came in a query string (so "false" / "5" convert the same way)
  private async query(
    source: ExportSource,
    body: InternalExportRequestDto,
  ): Promise<SelectQueryBuilder<ObjectLiteral>> {
    const raw: Record<string, string | string[]> = {};
    for (const [key, value] of Object.entries(body.query)) {
      if (key === 'page' || key === 'limit') continue;
      if (value === null || value === undefined || value === '') continue;
      raw[key] = Array.isArray(value) ? value.map(String) : String(value);
    }
    const query = (await this.validation.transform(raw, {
      type: 'query',
      metatype: source.queryDto,
    })) as object;
    const viewer: CurrentUserData = {
      ...body.actor,
      permissions: body.actor.permissions as Permission[],
    };
    return source.build(query, viewer);
  }
}

// providers: [...exportSourceProviders(PatientsExportSource)]
// controllers: [InternalExportController]
export function exportSourceProviders(
  ...sources: Type<ExportSource>[]
): Provider[] {
  return [
    ...sources,
    {
      provide: EXPORT_SOURCES,
      useFactory: (...instances: ExportSource[]) => instances,
      inject: sources,
    },
  ];
}
