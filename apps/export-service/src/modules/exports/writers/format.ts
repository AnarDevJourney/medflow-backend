import type { ExportCell, ExportColumnType } from '@medflow/common';

export type ExportLocale = 'az' | 'ru' | 'en';
export const EXPORT_LOCALES: readonly ExportLocale[] = ['az', 'ru', 'en'];

// Clinic time zone (DOC 12): every instant is shown as Baku wall time
const CLINIC_TZ = 'Asia/Baku';

// A column as the writers need it: what to call it, how to write it, and
// the user's labels for enum values (from the table, already translated)
export interface WriterColumn {
  key: string;
  header: string;
  type: ExportColumnType;
  labels?: Record<string, string>;
}

interface LocaleRules {
  // CSV field separator. az/ru Excel uses a decimal comma, so it expects
  // ';' between fields — with ',' every row lands in one column.
  csvDelimiter: string;
  decimal: string;
  yes: string;
  no: string;
  // XLSX number formats (Excel codes; Excel renders them in its own UI
  // language, the codes themselves are neutral)
  xlsxDate: string;
  xlsxDateTime: string;
}

const RULES: Record<ExportLocale, LocaleRules> = {
  az: {
    csvDelimiter: ';',
    decimal: ',',
    yes: 'Bəli',
    no: 'Xeyr',
    xlsxDate: 'dd.mm.yyyy',
    xlsxDateTime: 'dd.mm.yyyy hh:mm',
  },
  ru: {
    csvDelimiter: ';',
    decimal: ',',
    yes: 'Да',
    no: 'Нет',
    xlsxDate: 'dd.mm.yyyy',
    xlsxDateTime: 'dd.mm.yyyy hh:mm',
  },
  en: {
    csvDelimiter: ',',
    decimal: '.',
    yes: 'Yes',
    no: 'No',
    xlsxDate: 'dd mmm yyyy',
    xlsxDateTime: 'dd mmm yyyy hh:mm',
  },
};

export const rulesOf = (locale: ExportLocale): LocaleRules => RULES[locale];

// Excel number formats per column type
export function xlsxNumFmt(
  type: ExportColumnType,
  locale: ExportLocale,
): string | undefined {
  switch (type) {
    case 'money':
      return '#,##0.00 "₼"';
    case 'number':
      return '#,##0.##';
    case 'integer':
      return '0';
    case 'date':
      return RULES[locale].xlsxDate;
    case 'datetime':
      return RULES[locale].xlsxDateTime;
    default:
      return undefined;
  }
}

const wallClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: CLINIC_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

interface Parts {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

// ISO instant → Baku wall-clock parts
function clinicParts(iso: string): Parts | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = wallClock.formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return {
    y: get('year'),
    m: get('month'),
    d: get('day'),
    h: get('hour'),
    mi: get('minute'),
    s: get('second'),
  };
}

function dayParts(ymd: string): Parts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!match) return null;
  return { y: +match[1], m: +match[2], d: +match[3], h: 0, mi: 0, s: 0 };
}

const pad = (n: number) => String(n).padStart(2, '0');

// Excel has no time zones: a Date is written as the wall time it shows.
// exceljs converts with UTC, so the wall time goes in as a UTC date.
const asExcelDate = (p: Parts): Date =>
  new Date(Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s));

const label = (column: WriterColumn, value: string): string =>
  column.labels?.[value] ?? value;

// The table's own words for true / false if it sent them, else yes / no
function booleanText(
  column: WriterColumn,
  value: ExportCell,
  locale: ExportLocale,
): string {
  const flag = value === true || value === 'true';
  return (
    column.labels?.[String(flag)] ??
    (flag ? RULES[locale].yes : RULES[locale].no)
  );
}

// Typed value for an XLSX cell: real numbers and dates, never numbers as text
export function xlsxValue(
  column: WriterColumn,
  value: ExportCell,
  locale: ExportLocale,
): string | number | Date | null {
  if (value === null || value === undefined || value === '') return null;
  switch (column.type) {
    case 'number':
    case 'integer':
    case 'money': {
      const n = typeof value === 'number' ? value : Number(value);
      return Number.isFinite(n) ? n : String(value);
    }
    case 'date': {
      const p = dayParts(String(value));
      return p ? asExcelDate(p) : String(value);
    }
    case 'datetime': {
      const p = clinicParts(String(value));
      return p ? asExcelDate(p) : String(value);
    }
    case 'boolean':
      return booleanText(column, value, locale);
    case 'enum':
      return label(column, String(value));
    default:
      return String(value);
  }
}

// Text for a CSV field, written the way Excel in that language reads it
// back as a number / date: no thousands separators, the local decimal mark.
export function csvValue(
  column: WriterColumn,
  value: ExportCell,
  locale: ExportLocale,
): string {
  if (value === null || value === undefined) return '';
  const rules = RULES[locale];
  switch (column.type) {
    case 'number':
    case 'integer':
    case 'money': {
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(n)) return String(value);
      const text = column.type === 'money' ? n.toFixed(2) : String(n);
      return text.replace('.', rules.decimal);
    }
    case 'date': {
      const p = dayParts(String(value));
      if (!p) return String(value);
      return locale === 'en'
        ? `${p.y}-${pad(p.m)}-${pad(p.d)}`
        : `${pad(p.d)}.${pad(p.m)}.${p.y}`;
    }
    case 'datetime': {
      const p = clinicParts(String(value));
      if (!p) return String(value);
      return locale === 'en'
        ? `${p.y}-${pad(p.m)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}`
        : `${pad(p.d)}.${pad(p.m)}.${p.y} ${pad(p.h)}:${pad(p.mi)}`;
    }
    case 'boolean':
      return booleanText(column, value, locale);
    case 'enum':
      return label(column, String(value));
    default:
      return String(value);
  }
}

// Text a spreadsheet would run as a formula (=, +, -, @, tab, CR at the
// start) is prefixed with an apostrophe — "CSV injection": a patient
// named "=HYPERLINK(...)" must stay a name. A phone number or a plain
// signed number ("+994 50 123 45 67", "-5") cannot run and stays as is.
export function neutralizeFormula(text: string): string {
  if (/^[=@\t\r]/.test(text)) return `'${text}`;
  if (/^[+-]/.test(text) && !/^[+-][\d\s().-]*$/.test(text)) return `'${text}`;
  return text;
}

// Clinic-time stamp for file names: '2026-12-08_1430'
export function fileStamp(now = new Date()): string {
  const p = clinicParts(now.toISOString())!;
  return `${p.y}-${pad(p.m)}-${pad(p.d)}_${pad(p.h)}${pad(p.mi)}`;
}
