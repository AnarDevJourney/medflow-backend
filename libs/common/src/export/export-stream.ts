import type { Response } from 'express';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import QueryStream from 'pg-query-stream';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { RawSqlResultsToEntityTransformer } from 'typeorm/query-builder/transformer/RawSqlResultsToEntityTransformer.js';
import {
  EXPORT_END_KEY,
  type ExportEndLine,
  type ExportRow,
} from './export-contract';

// Rows fetched from Postgres per round trip. Memory use is about this many
// rows, whatever the export size.
const BATCH_SIZE = 500;

interface PgClient {
  query(stream: QueryStream): QueryStream;
}

// Streams a query to the HTTP response as NDJSON without loading it:
// a server-side cursor (pg-query-stream) reads BATCH_SIZE rows at a time,
// each raw row is turned into its entity by TypeORM's own transformer (so
// column types, numeric transformers and many-to-one joins work exactly as
// in getMany) and then into one JSON line. pipeline() carries backpressure
// end to end: when export-service reads slowly, the cursor waits.
//
// The query runner is ours, so it is released however the stream ends —
// finished, failed, or cut by the client (export cancelled): pipeline
// destroys the cursor (CLOSE on the server) before we release.
//
// Only many-to-one / one-to-one joins: a one-to-many join would repeat the
// parent row per child.
export async function streamQueryAsNdjson<E extends ObjectLiteral>(
  qb: SelectQueryBuilder<E>,
  toRow: (entity: E) => ExportRow,
  res: Response,
): Promise<void> {
  const [sql, parameters] = qb.getQueryAndParameters();
  const runner = qb.connection.createQueryRunner();
  try {
    const client = (await runner.connect()) as PgClient;
    const transformer = new RawSqlResultsToEntityTransformer(
      qb.expressionMap,
      qb.connection.driver,
      [],
      [],
      runner,
    );
    const alias = qb.expressionMap.mainAlias!;
    let rows = 0;

    const toLines = new Transform({
      writableObjectMode: true,
      transform(raw: ObjectLiteral, _encoding, done) {
        try {
          const [entity] = transformer.transform([raw], alias) as E[];
          rows += 1;
          done(null, `${JSON.stringify(toRow(entity))}\n`);
        } catch (error) {
          done(error as Error);
        }
      },
      flush(done) {
        const end: ExportEndLine = { [EXPORT_END_KEY]: true, rows };
        done(null, `${JSON.stringify(end)}\n`);
      },
    });

    const source = client.query(
      new QueryStream(sql, parameters as unknown[], { batchSize: BATCH_SIZE }),
    );
    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    await pipeline(source, toLines, res);
  } finally {
    await runner.release();
  }
}
