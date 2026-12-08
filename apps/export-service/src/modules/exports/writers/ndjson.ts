import { Transform, type TransformCallback } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { EXPORT_END_KEY, type ExportRow } from '@medflow/common';

// The owning service stopped before its END line: a short file would look
// complete, so the export fails instead
export class SourceInterruptedError extends Error {
  constructor() {
    super('The data stream ended before the last row');
    this.name = 'SourceInterruptedError';
  }
}

// One line longer than this is not a table row
const MAX_LINE_BYTES = 1024 * 1024;

// Bytes of the rows stream → one object per row. Lines may be split
// anywhere across chunks (and a UTF-8 letter across two chunks — hence the
// decoder). The END line is checked and not passed on.
export class NdjsonRowParser extends Transform {
  private readonly decoder = new StringDecoder('utf8');
  private rest = '';
  private ended = false;
  private rows = 0;

  constructor() {
    super({ readableObjectMode: true, readableHighWaterMark: 256 });
  }

  _transform(
    chunk: Buffer,
    _encoding: BufferEncoding,
    done: TransformCallback,
  ) {
    try {
      const text = this.rest + this.decoder.write(chunk);
      const lines = text.split('\n');
      this.rest = lines.pop() ?? '';
      if (this.rest.length > MAX_LINE_BYTES) {
        throw new Error('A row of the data stream is too long');
      }
      for (const line of lines) this.line(line);
      done();
    } catch (error) {
      done(error as Error);
    }
  }

  _flush(done: TransformCallback) {
    try {
      this.line(this.rest + this.decoder.end());
      if (!this.ended) throw new SourceInterruptedError();
      done();
    } catch (error) {
      done(error as Error);
    }
  }

  private line(line: string) {
    if (!line.trim()) return;
    if (this.ended) throw new Error('Data after the end of the stream');
    const value = JSON.parse(line) as ExportRow & {
      [EXPORT_END_KEY]?: true;
      rows?: number;
    };
    if (value[EXPORT_END_KEY]) {
      if (value.rows !== this.rows) throw new SourceInterruptedError();
      this.ended = true;
      return;
    }
    this.rows += 1;
    this.push(value);
  }
}
