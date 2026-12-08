import ExcelJS from 'exceljs';
import { once } from 'node:events';
import { Writable, type Writable as WritableStream } from 'node:stream';
import { setImmediate as yieldToLoop } from 'node:timers/promises';
import type { ExportRow } from '@medflow/common';
import {
  csvValue,
  type ExportLocale,
  neutralizeFormula,
  rulesOf,
  type WriterColumn,
  xlsxNumFmt,
  xlsxValue,
} from './format';

export type ExportFormat = 'xlsx' | 'csv';

type ZipEntryStream = NodeJS.EventEmitter & {
  _writableState?: { needDrain?: boolean };
};
export const EXPORT_FORMATS: readonly ExportFormat[] = ['xlsx', 'csv'];

export const CONTENT_TYPES: Record<ExportFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
};

export interface WriterOptions {
  columns: WriterColumn[];
  locale: ExportLocale;
  sheetName: string;
}

// Row objects in, file bytes out (into `out`). Both writers wait for `out`
// to drain, so a slow reader (the browser, MinIO) slows the rows down
// instead of piling bytes up in memory.
export function createFileWriter(
  format: ExportFormat,
  out: WritableStream,
  options: WriterOptions,
): Writable {
  return format === 'csv'
    ? new CsvWriter(out, options)
    : new XlsxWriter(out, options);
}

// Shared: an `out` that fails or closes early (client gone, upload
// aborted) fails the writer too, which fails the whole pipeline
abstract class FileWriter extends Writable {
  private outFinished = false;

  protected constructor(protected readonly out: WritableStream) {
    super({ objectMode: true, highWaterMark: 64 });
    out.once('error', (error) => this.destroy(error));
    out.once('finish', () => (this.outFinished = true));
    out.once('close', () => {
      if (!this.outFinished) this.destroy(new Error('Output closed early'));
    });
  }

  // Waits while `out` holds more than its high-water mark
  protected async drained(): Promise<void> {
    if (this.out.writableNeedDrain) await once(this.out, 'drain');
  }
}

const CSV_FLUSH_CHARS = 64 * 1024;

// CSV: UTF-8 with BOM (without it Excel reads ə, ş, ı and Cyrillic as
// mojibake), the locale's separator, RFC 4180 quoting, formula-safe text
class CsvWriter extends FileWriter {
  private readonly delimiter: string;
  private buffer: string;

  constructor(
    out: WritableStream,
    private readonly options: WriterOptions,
  ) {
    super(out);
    this.delimiter = rulesOf(options.locale).csvDelimiter;
    const header = options.columns
      .map((c) => this.field(c.header))
      .join(this.delimiter);
    this.buffer = `﻿${header}\r\n`;
  }

  _write(row: ExportRow, _encoding: BufferEncoding, done: (e?: Error) => void) {
    const { columns, locale } = this.options;
    this.buffer += `${columns
      .map((c) => {
        const text = csvValue(c, row[c.key] ?? null, locale);
        const safe = c.type === 'text' ? neutralizeFormula(text) : text;
        return this.field(safe);
      })
      .join(this.delimiter)}\r\n`;
    if (this.buffer.length < CSV_FLUSH_CHARS) return done();
    this.flushBuffer().then(() => done(), done);
  }

  _final(done: (e?: Error) => void) {
    this.flushBuffer()
      .then(() => this.out.end())
      .then(() => done(), done);
  }

  private async flushBuffer() {
    if (!this.buffer) return;
    const chunk = this.buffer;
    this.buffer = '';
    this.out.write(chunk);
    await this.drained();
  }

  // Quoted only when needed: the separator in use, a quote, a line break
  // or edge spaces (a decimal comma is fine when the separator is ';')
  private field(text: string): string {
    const needsQuotes =
      text.includes(this.delimiter) ||
      /["\r\n]/.test(text) ||
      text !== text.trim();
    return needsQuotes ? `"${text.replace(/"/g, '""')}"` : text;
  }
}

// Rows looked at for the column widths. A streamed sheet must declare its
// columns before the first row is written, so the widths come from the
// header and these first rows — not from every row (that would mean
// holding the whole file).
const WIDTH_SAMPLE_ROWS = 200;
const MIN_WIDTH = 8;
const MAX_WIDTH = 60;
const YIELD_EVERY_ROWS = 500;

// XLSX via exceljs' streaming writer: bold, frozen header with a filter,
// widths from the sample, real numbers / dates with Excel formats.
class XlsxWriter extends FileWriter {
  private readonly workbook: ExcelJS.stream.xlsx.WorkbookWriter;
  private sheet?: ExcelJS.Worksheet;
  private sample: ExportRow[] = [];
  private written = 0;

  constructor(
    out: WritableStream,
    private readonly options: WriterOptions,
  ) {
    super(out);
    this.workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: out,
      useStyles: true,
      // inline strings: nothing is kept in memory until the end
      useSharedStrings: false,
    });
    this.workbook.creator = 'MedFlow';
    this.workbook.created = new Date();
  }

  _write(row: ExportRow, _encoding: BufferEncoding, done: (e?: Error) => void) {
    try {
      if (!this.sheet) {
        this.sample.push(row);
        if (this.sample.length < WIDTH_SAMPLE_ROWS) return done();
        this.start();
        return this.after().then(() => done(), done);
      }
      this.addRow(row);
      this.after().then(() => done(), done);
    } catch (error) {
      done(error as Error);
    }
  }

  _final(done: (e?: Error) => void) {
    try {
      if (!this.sheet) this.start();
      this.sheet!.commit();
      this.workbook.commit().then(() => done(), done);
    } catch (error) {
      done(error as Error);
    }
  }

  private start() {
    const { columns, locale } = this.options;
    const sheet = this.workbook.addWorksheet(this.options.sheetName, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    sheet.columns = columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: this.widthOf(c),
      style: { numFmt: xlsxNumFmt(c.type, locale) },
    }));
    const header = sheet.getRow(1);
    header.font = { bold: true };
    header.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFEFF4F3' },
    };
    header.border = { bottom: { style: 'thin', color: { argb: 'FFB8C4C2' } } };
    header.alignment = { vertical: 'middle' };
    header.commit();
    if (columns.length > 0) {
      sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: columns.length },
      };
    }
    this.sheet = sheet;
    for (const row of this.sample) this.addRow(row);
    this.sample = [];
  }

  private addRow(row: ExportRow) {
    const { columns, locale } = this.options;
    const values: Record<string, unknown> = {};
    for (const c of columns)
      values[c.key] = xlsxValue(c, row[c.key] ?? null, locale);
    this.sheet!.addRow(values).commit();
    this.written += 1;
  }

  // Backpressure. exceljs' sheet buffer (StreamBuf) writes into the zip
  // entry stream without looking at write()'s answer, so rows made faster
  // than zlib compresses them would pile up in memory (measured: +45 MB
  // per 100k rows). We wait on that entry stream ourselves, and on `out`
  // (browser / MinIO). Measured after: flat memory, same speed.
  private async after() {
    const entry = this.zipEntry();
    if (entry?._writableState?.needDrain) {
      await once(entry, 'drain');
    } else if (this.out.writableNeedDrain) {
      await this.drained();
    } else if (this.written % YIELD_EVERY_ROWS === 0) {
      await yieldToLoop();
    }
  }

  // exceljs 4.4 internals: worksheet.stream (StreamBuf) pipes into the
  // archiver entry (a readable-stream PassThrough). Missing → we fall back
  // to watching `out` only.
  private zipEntry(): ZipEntryStream | undefined {
    const sheet = this.sheet as unknown as {
      stream?: { pipes?: ZipEntryStream[] };
    };
    return sheet.stream?.pipes?.[0];
  }

  private widthOf(column: WriterColumn): number {
    const { locale } = this.options;
    let longest = column.header.length + 3; // + the filter button
    for (const row of this.sample) {
      const length = csvValue(column, row[column.key] ?? null, locale).length;
      if (length > longest) longest = length;
    }
    if (column.type === 'money') longest += 3; // grouping + " ₼"
    return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, longest + 2));
  }
}
