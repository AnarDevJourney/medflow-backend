import { Transform, type Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ExportRow } from '@medflow/common';
import { createFileWriter, type ExportFormat } from './writers/file-writers';
import type { ExportLocale, WriterColumn } from './writers/format';
import { NdjsonRowParser } from './writers/ndjson';

export interface PipelineInput {
  // NDJSON bytes from the owning service
  source: Readable;
  format: ExportFormat;
  locale: ExportLocale;
  columns: WriterColumn[];
  sheetName: string;
  // Where the file bytes go: the HTTP response or the MinIO upload stream
  destination: Writable;
  onProgress?: (rows: number) => void;
}

export interface PipelineResult {
  rows: number;
  bytes: number;
}

// rows:  source ─► NDJSON parser ─► row counter ─► file writer ─┐
// bytes:                                     ┌──────────────────┘
//                                            ▼
//                                     byte counter ─► destination
//
// Two pipelines joined by the byte counter; both carry backpressure, so at
// any moment only a few hundred rows and one buffer of bytes are in
// memory. If either side fails (a cut stream, the browser gone, MinIO
// down, a cancel) everything is torn down and the promise rejects.
export async function runExportPipeline(
  input: PipelineInput,
): Promise<PipelineResult> {
  let rows = 0;
  let bytes = 0;

  const counter = new Transform({
    objectMode: true,
    transform(row: ExportRow, _encoding, done) {
      rows += 1;
      input.onProgress?.(rows);
      done(null, row);
    },
  });
  const byteCounter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      done(null, chunk);
    },
  });
  const writer = createFileWriter(input.format, byteCounter, {
    columns: input.columns,
    locale: input.locale,
    sheetName: input.sheetName,
  });

  const rowSide = pipeline(
    input.source,
    new NdjsonRowParser(),
    counter,
    writer,
  );
  const byteSide = pipeline(byteCounter, input.destination);
  // The first failure wins; the other side is destroyed by it
  rowSide.catch((error: Error) => byteCounter.destroy(error));
  byteSide.catch((error: Error) => writer.destroy(error));
  await Promise.all([rowSide, byteSide]);
  return { rows, bytes };
}
