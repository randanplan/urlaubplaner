import type { AbsenceStatus, AbsenceType, FederalState, IsoWeekday } from '../../shared/types';
import { FEDERAL_STATES } from '../../shared/types';

export const MONTH_NAMES_DE = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

export const MONTH_SHORT_NAMES_DE = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
];

export const WEEKDAY_SHORT_DE: Record<IsoWeekday, string> = {
  1: 'Mo',
  2: 'Di',
  3: 'Mi',
  4: 'Do',
  5: 'Fr',
  6: 'Sa',
  7: 'So',
};

export const WEEKDAY_INITIAL_DE: Record<IsoWeekday, string> = {
  1: 'M',
  2: 'D',
  3: 'M',
  4: 'D',
  5: 'F',
  6: 'S',
  7: 'S',
};

export const ALL_ISO_WEEKDAYS: IsoWeekday[] = [1, 2, 3, 4, 5, 6, 7];

export const ABSENCE_BADGE_STYLES: Record<
  AbsenceType,
  { bg: string; text: string; border: string; bar: string; dot: string }
> = {
  vacation: {
    bg: 'bg-blue-50',
    text: 'text-blue-700',
    border: 'border-blue-200',
    bar: 'bg-blue-600 text-white',
    dot: 'bg-blue-600',
  },
  sick: {
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    border: 'border-rose-200',
    bar: 'bg-rose-500 text-white',
    dot: 'bg-rose-500',
  },
  special: {
    bg: 'bg-violet-50',
    text: 'text-violet-700',
    border: 'border-violet-200',
    bar: 'bg-violet-600 text-white',
    dot: 'bg-violet-600',
  },
  flextime: {
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
    bar: 'bg-amber-500 text-white',
    dot: 'bg-amber-500',
  },
  remote: {
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    border: 'border-emerald-200',
    bar: 'bg-emerald-500 text-white',
    dot: 'bg-emerald-500',
  },
};

export const STATUS_META: Record<AbsenceStatus, { label: string; className: string }> = {
  pending: {
    label: 'Ausstehend',
    className: 'bg-amber-50 text-amber-800 border border-amber-200',
  },
  approved: {
    label: 'Genehmigt',
    className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  rejected: {
    label: 'Abgelehnt',
    className: 'bg-rose-50 text-rose-700 border border-rose-200',
  },
  cancelled: {
    label: 'Storniert',
    className: 'bg-slate-100 text-slate-600 border border-slate-200',
  },
};

export function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.trim().replace(/^#/, '');
  let r: number;
  let g: number;
  let b: number;

  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    r = parseInt(cleaned.slice(0, 2), 16);
    g = parseInt(cleaned.slice(2, 4), 16);
    b = parseInt(cleaned.slice(4, 6), 16);
  } else if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    r = parseInt(cleaned[0] + cleaned[0], 16);
    g = parseInt(cleaned[1] + cleaned[1], 16);
    b = parseInt(cleaned[2] + cleaned[2], 16);
  } else {
    return `rgba(37, 99, 235, ${alpha})`;
  }

  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function formatDateDe(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function formatDateShortDe(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.`;
}

export function formatDateRangeDe(startDate: string, endDate: string): string {
  if (startDate === endDate) return formatDateDe(startDate);
  return `${formatDateDe(startDate)} – ${formatDateDe(endDate)}`;
}

const DATE_TIME_DE_FORMATTER = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDateTimeDe(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  return `${DATE_TIME_DE_FORMATTER.format(date)} Uhr`;
}

export function formatDaysDe(days: number): string {
  const formatted = Number.isInteger(days)
    ? String(days)
    : days.toFixed(1).replace('.', ',');
  return `${formatted} ${days === 1 ? 'Tag' : 'Tage'}`;
}

export function getStateName(code: FederalState): string {
  return FEDERAL_STATES.find((s) => s.code === code)?.name ?? code;
}

export function formatWorkingDaysCompact(days: IsoWeekday[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 5 && sorted.every((d, i) => d === i + 1)) {
    return 'Mo–Fr (Vollzeit)';
  }
  if (sorted.length === 4 && sorted.every((d, i) => d === i + 1)) {
    return 'Mo–Do (Teilzeit)';
  }
  if (sorted.length === 3 && sorted.every((d, i) => d === i + 1)) {
    return 'Mo–Mi (Teilzeit)';
  }
  return `${sorted.map((d) => WEEKDAY_SHORT_DE[d]).join(', ')}`;
}

export function getDaysInMonthIso(year: number, monthIndex: number): string[] {
  const count = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const mm = String(monthIndex + 1).padStart(2, '0');
  const days: string[] = [];
  for (let d = 1; d <= count; d += 1) {
    days.push(`${year}-${mm}-${String(d).padStart(2, '0')}`);
  }
  return days;
}

export function getMonthsOfYearWithDays(year: number): Array<{
  monthIndex: number;
  label: string;
  shortLabel: string;
  days: string[];
}> {
  return MONTH_NAMES_DE.map((label, monthIndex) => ({
    monthIndex,
    label,
    shortLabel: MONTH_SHORT_NAMES_DE[monthIndex],
    days: getDaysInMonthIso(year, monthIndex),
  }));
}

export function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}
