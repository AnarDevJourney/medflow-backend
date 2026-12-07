import { HttpStatus } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { ErrorCode } from '../constants/error-codes';
import { AppException } from '../exceptions/app.exception';

// Dashboard statistics share one period shape: clinic calendar days
// (Asia/Baku, UTC+4 all year), both ends included.
export const CLINIC_TZ = 'Asia/Baku';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class StatsRangeQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @Matches(DAY, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Matches(DAY, { message: 'to must be YYYY-MM-DD' })
  to?: string;
}

export const clinicDay = (d = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC_TZ }).format(d);

export const addClinicDays = (day: string, n: number): string => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Midnight of a clinic day as an instant
export const clinicMidnight = (day: string): Date =>
  new Date(`${day}T00:00:00+04:00`);

export const daysFromTo = (from: string, to: string): string[] => {
  const days: string[] = [];
  for (let d = from; d <= to; d = addClinicDays(d, 1)) days.push(d);
  return days;
};

export interface StatsRange {
  from: string;
  to: string;
  length: number; // days
  days: string[];
  // [start, end) instants of the period and of the same-length period before
  start: Date;
  end: Date;
  previousStart: Date;
  previousEnd: Date;
}

// from/to → a checked period. Default: the last `defaultDays` days up to
// today. from > to and periods longer than `maxDays` are 400s.
export function resolveStatsRange(
  query: { from?: string; to?: string },
  { defaultDays = 30, maxDays = 366 } = {},
): StatsRange {
  const to = query.to ?? clinicDay();
  const from = query.from ?? addClinicDays(to, -(defaultDays - 1));
  if (from > to) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_ERROR,
      'from must not be after to',
      { field: 'from' },
    );
  }
  const days = daysFromTo(from, to);
  if (days.length > maxDays) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_ERROR,
      `At most ${maxDays} days at once`,
      { field: 'from' },
    );
  }
  return {
    from,
    to,
    length: days.length,
    days,
    start: clinicMidnight(from),
    end: clinicMidnight(addClinicDays(to, 1)),
    previousStart: clinicMidnight(addClinicDays(from, -days.length)),
    previousEnd: clinicMidnight(from),
  };
}

// Rounds to one decimal; null when there is nothing to divide by
export const percent = (part: number, whole: number): number | null =>
  whole ? Math.round((part / whole) * 1000) / 10 : null;
