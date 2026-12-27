import type {
  Absence,
  AbsenceCalculationResult,
  AbsenceType,
  ConflictCheckResult,
  ConflictWarning,
  DayBreakdownItem,
  Employee,
  FederalState,
  HolidayEntry,
  IsoWeekday,
  TeamSettings,
  VacationBalance,
} from './types.js';

const MS_PER_DAY = 86_400_000;

/** Parse YYYY-MM-DD strictly in UTC to avoid DST shifts. */
export function parseIsoDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error(`Ungültiges Datumsformat (erwartet YYYY-MM-DD): ${dateStr}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`Ungültiges Kalenderdatum: ${dateStr}`);
  }
  return date;
}

export function formatIsoDate(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(dateStr: string, days: number): string {
  const d = parseIsoDate(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return formatIsoDate(d);
}

/** ISO weekday: 1 = Monday ... 7 = Sunday */
export function getIsoWeekday(dateStr: string): IsoWeekday {
  const day = parseIsoDate(dateStr).getUTCDay();
  return (day === 0 ? 7 : day) as IsoWeekday;
}

export function enumerateDateRange(startDate: string, endDate: string): string[] {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  if (start.getTime() > end.getTime()) {
    return [];
  }
  const result: string[] = [];
  const totalDays = Math.round((end.getTime() - start.getTime()) / MS_PER_DAY);
  for (let i = 0; i <= totalDays; i += 1) {
    result.push(formatIsoDate(new Date(start.getTime() + i * MS_PER_DAY)));
  }
  return result;
}

/**
 * Meeus/Jones/Butcher Gregorian Easter Sunday calculation in UTC.
 */
export function getEasterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return formatIsoDate(new Date(Date.UTC(year, month - 1, day)));
}

/**
 * Compute Buß- und Bettag (Wednesday before Nov 23) for Saxony (DE-SN).
 */
function getBussUndBettag(year: number): string {
  const nov23 = new Date(Date.UTC(year, 10, 23));
  const dow = nov23.getUTCDay(); // 0 = Sun, 3 = Wed
  const diff = dow >= 3 ? dow - 3 : dow + 4;
  nov23.setUTCDate(nov23.getUTCDate() - (diff === 0 ? 7 : diff));
  return formatIsoDate(nov23);
}

/**
 * Returns sorted legal public holidays for a German federal state.
 * Defaults to Rhineland-Palatinate (DE-RP) with its 11 statutory holidays.
 */
export function getGermanHolidays(
  year: number,
  state: FederalState = 'DE-RP',
): HolidayEntry[] {
  const easter = getEasterSunday(year);
  const holidays: HolidayEntry[] = [
    { date: `${year}-01-01`, name: 'Neujahr', isStateSpecific: false },
    { date: addDaysIso(easter, -2), name: 'Karfreitag', isStateSpecific: false },
    { date: addDaysIso(easter, 1), name: 'Ostermontag', isStateSpecific: false },
    { date: `${year}-05-01`, name: 'Tag der Arbeit', isStateSpecific: false },
    { date: addDaysIso(easter, 39), name: 'Christi Himmelfahrt', isStateSpecific: false },
    { date: addDaysIso(easter, 50), name: 'Pfingstmontag', isStateSpecific: false },
    { date: `${year}-10-03`, name: 'Tag der Deutschen Einheit', isStateSpecific: false },
    { date: `${year}-12-25`, name: '1. Weihnachtsfeiertag', isStateSpecific: false },
    { date: `${year}-12-26`, name: '2. Weihnachtsfeiertag', isStateSpecific: false },
  ];

  // Heilige Drei Könige (06.01.)
  if (state === 'DE-BW' || state === 'DE-BY' || state === 'DE-ST') {
    holidays.push({
      date: `${year}-01-06`,
      name: 'Heilige Drei Könige',
      isStateSpecific: true,
    });
  }

  // Internationaler Frauentag (08.03.)
  if (state === 'DE-BE' || state === 'DE-MV') {
    holidays.push({
      date: `${year}-03-08`,
      name: 'Internationaler Frauentag',
      isStateSpecific: true,
    });
  }

  // Ostersonntag (nur Brandenburg)
  if (state === 'DE-BB') {
    holidays.push({
      date: easter,
      name: 'Ostersonntag',
      isStateSpecific: true,
    });
    holidays.push({
      date: addDaysIso(easter, 49),
      name: 'Pfingstsonntag',
      isStateSpecific: true,
    });
  }

  // Fronleichnam (+60) – u. a. Rheinland-Pfalz (DE-RP)
  if (
    state === 'DE-RP' ||
    state === 'DE-BW' ||
    state === 'DE-BY' ||
    state === 'DE-HE' ||
    state === 'DE-NW' ||
    state === 'DE-SL'
  ) {
    holidays.push({
      date: addDaysIso(easter, 60),
      name: 'Fronleichnam',
      isStateSpecific: true,
    });
  }

  // Mariä Himmelfahrt (15.08.)
  if (state === 'DE-SL') {
    holidays.push({
      date: `${year}-08-15`,
      name: 'Mariä Himmelfahrt',
      isStateSpecific: true,
    });
  }

  // Weltkindertag (20.09.)
  if (state === 'DE-TH') {
    holidays.push({
      date: `${year}-09-20`,
      name: 'Weltkindertag',
      isStateSpecific: true,
    });
  }

  // Reformationstag (31.10.)
  if (
    state === 'DE-BB' ||
    state === 'DE-HB' ||
    state === 'DE-HH' ||
    state === 'DE-MV' ||
    state === 'DE-NI' ||
    state === 'DE-SN' ||
    state === 'DE-ST' ||
    state === 'DE-SH' ||
    state === 'DE-TH'
  ) {
    holidays.push({
      date: `${year}-10-31`,
      name: 'Reformationstag',
      isStateSpecific: true,
    });
  }

  // Allerheiligen (01.11.) – u. a. Rheinland-Pfalz (DE-RP)
  if (
    state === 'DE-RP' ||
    state === 'DE-BW' ||
    state === 'DE-BY' ||
    state === 'DE-NW' ||
    state === 'DE-SL'
  ) {
    holidays.push({
      date: `${year}-11-01`,
      name: 'Allerheiligen',
      isStateSpecific: true,
    });
  }

  // Buß- und Bettag (nur Sachsen)
  if (state === 'DE-SN') {
    holidays.push({
      date: getBussUndBettag(year),
      name: 'Buß- und Bettag',
      isStateSpecific: true,
    });
  }

  return holidays.sort((a, b) => a.date.localeCompare(b.date));
}

export function getHolidayMapForYears(
  years: number[],
  state: FederalState = 'DE-RP',
): Map<string, HolidayEntry> {
  const map = new Map<string, HolidayEntry>();
  const uniqueYears = [...new Set(years)];
  for (const year of uniqueYears) {
    for (const holiday of getGermanHolidays(year, state)) {
      map.set(holiday.date, holiday);
    }
  }
  return map;
}

export function doesAbsenceDeductVacation(type: AbsenceType): boolean {
  return type === 'vacation';
}

export interface CalculateAbsenceDaysParams {
  startDate: string;
  endDate: string;
  type: AbsenceType;
  workingDays?: IsoWeekday[];
  state?: FederalState;
  isHalfDay?: boolean;
  halfDayChristmasEve?: boolean;
  halfDayNewYearsEve?: boolean;
}

export function calculateAbsenceDays(
  params: CalculateAbsenceDaysParams,
): AbsenceCalculationResult {
  const {
    startDate,
    endDate,
    type,
    workingDays = [1, 2, 3, 4, 5],
    state = 'DE-RP',
    isHalfDay = false,
    halfDayChristmasEve = true,
    halfDayNewYearsEve = true,
  } = params;

  const dates = enumerateDateRange(startDate, endDate);
  if (dates.length === 0) {
    return {
      workingDays: 0,
      deductedVacationDays: 0,
      holidayDates: [],
      breakdown: [],
    };
  }

  const years = dates.map((d) => Number(d.slice(0, 4)));
  const holidayMap = getHolidayMapForYears(years, state);
  const workingDaySet = new Set<number>(workingDays);
  const isSingleDay = dates.length === 1;

  const breakdown: DayBreakdownItem[] = [];
  const holidayDates: string[] = [];
  let totalWorkingDays = 0;

  for (const date of dates) {
    const isoWeekday = getIsoWeekday(date);
    const holiday = holidayMap.get(date) ?? null;
    const isWorkingDay = workingDaySet.has(isoWeekday);

    if (holiday) {
      if (isWorkingDay) {
        holidayDates.push(date);
      }
      breakdown.push({
        date,
        isoWeekday,
        isWorkingDay,
        holidayName: holiday.name,
        countedDays: 0,
        reason: 'holiday',
      });
      continue;
    }

    if (!isWorkingDay) {
      breakdown.push({
        date,
        isoWeekday,
        isWorkingDay: false,
        holidayName: null,
        countedDays: 0,
        reason: 'non-working-day',
      });
      continue;
    }

    const mmdd = date.slice(5);
    let countedDays = 1;
    let reason: DayBreakdownItem['reason'] = 'workday';

    if (mmdd === '12-24' && halfDayChristmasEve) {
      countedDays = 0.5;
      reason = 'christmas-eve';
    } else if (mmdd === '12-31' && halfDayNewYearsEve) {
      countedDays = 0.5;
      reason = 'new-years-eve';
    }

    if (isHalfDay && isSingleDay) {
      countedDays = Math.min(countedDays, 0.5);
      reason = 'half-day';
    }

    totalWorkingDays += countedDays;
    breakdown.push({
      date,
      isoWeekday,
      isWorkingDay: true,
      holidayName: null,
      countedDays,
      reason,
    });
  }

  const roundedDays = Math.round(totalWorkingDays * 10) / 10;

  return {
    workingDays: roundedDays,
    deductedVacationDays: doesAbsenceDeductVacation(type) ? roundedDays : 0,
    holidayDates,
    breakdown,
  };
}

/**
 * Computes vacation days falling strictly inside the given calendar year.
 * Correctly handles cross-year vacation requests (e.g. 2026-12-28 .. 2027-01-05).
 */
export function calculateVacationBalance(
  employee: Employee,
  absences: Absence[],
  year: number,
  settings?: Pick<TeamSettings, 'defaultState' | 'halfDayChristmasEve' | 'halfDayNewYearsEve'>,
): VacationBalance {
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;

  let usedDays = 0;
  let pendingDays = 0;

  for (const absence of absences) {
    if (absence.employeeId !== employee.id) continue;
    if (!doesAbsenceDeductVacation(absence.type)) continue;
    if (absence.status !== 'approved' && absence.status !== 'pending') continue;

    // Overlap check with target year
    if (absence.endDate < yearStart || absence.startDate > yearEnd) continue;

    const clampedStart = absence.startDate < yearStart ? yearStart : absence.startDate;
    const clampedEnd = absence.endDate > yearEnd ? yearEnd : absence.endDate;

    let daysForYear: number;
    if (clampedStart === absence.startDate && clampedEnd === absence.endDate) {
      daysForYear = absence.deductedDays;
    } else {
      daysForYear = calculateAbsenceDays({
        startDate: clampedStart,
        endDate: clampedEnd,
        type: absence.type,
        workingDays: employee.workingDays,
        state: settings?.defaultState ?? 'DE-RP',
        isHalfDay: absence.isHalfDay,
        halfDayChristmasEve: settings?.halfDayChristmasEve ?? true,
        halfDayNewYearsEve: settings?.halfDayNewYearsEve ?? true,
      }).deductedVacationDays;
    }

    if (absence.status === 'approved') {
      usedDays += daysForYear;
    } else {
      pendingDays += daysForYear;
    }
  }

  usedDays = Math.round(usedDays * 10) / 10;
  pendingDays = Math.round(pendingDays * 10) / 10;
  const totalAllowance = Math.round((employee.annualAllowance + employee.carryoverDays) * 10) / 10;
  const remainingDays = Math.round((totalAllowance - usedDays - pendingDays) * 10) / 10;

  return {
    year,
    annualAllowance: employee.annualAllowance,
    carryoverDays: employee.carryoverDays,
    totalAllowance,
    usedDays,
    pendingDays,
    remainingDays,
  };
}

function rangesOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  return startA <= endB && startB <= endA;
}

export interface ConflictCandidate {
  id?: string;
  employeeId: string;
  type: AbsenceType;
  startDate: string;
  endDate: string;
  substituteEmployeeId?: string | null;
}

/**
 * Evaluates soft conflicts for a candidate absence:
 * - overlapping colleague absences (approved/pending, excluding remote work)
 * - selected substitute being absent in the same range
 * - days where active team presence falls below settings.minPresentEmployees
 */
export function evaluateConflicts(
  candidate: ConflictCandidate,
  employees: Employee[],
  absences: Absence[],
  settings: Pick<TeamSettings, 'defaultState' | 'minPresentEmployees'>,
): ConflictCheckResult {
  const activeEmployees = employees.filter((e) => e.isActive);
  const employeeMap = new Map(activeEmployees.map((e) => [e.id, e]));
  const relevantAbsences = absences.filter(
    (a) =>
      a.id !== candidate.id &&
      (a.status === 'approved' || a.status === 'pending') &&
      a.type !== 'remote' &&
      employeeMap.has(a.employeeId),
  );

  // If the candidate itself is Homeoffice, it does not reduce physical/team presence
  if (candidate.type === 'remote') {
    return {
      overlappingAbsences: [],
      substituteConflicts: [],
      minPresentViolationDays: [],
      warnings: [],
    };
  }

  const overlappingAbsences = relevantAbsences.filter(
    (a) =>
      a.employeeId !== candidate.employeeId &&
      rangesOverlap(candidate.startDate, candidate.endDate, a.startDate, a.endDate),
  );

  const substituteConflicts = candidate.substituteEmployeeId
    ? overlappingAbsences.filter((a) => a.employeeId === candidate.substituteEmployeeId)
    : [];

  const dates = enumerateDateRange(candidate.startDate, candidate.endDate);
  const holidayMap = getHolidayMapForYears(
    dates.map((d) => Number(d.slice(0, 4))),
    settings.defaultState,
  );

  const minPresentViolationDays: Array<{ date: string; presentCount: number; required: number }> = [];

  for (const date of dates) {
    if (holidayMap.has(date)) continue;
    const isoWeekday = getIsoWeekday(date);
    const scheduledToday = activeEmployees.filter((e) => e.workingDays.includes(isoWeekday));
    if (scheduledToday.length === 0) continue;

    let absentCount = 0;
    for (const emp of scheduledToday) {
      if (emp.id === candidate.employeeId) {
        absentCount += 1;
        continue;
      }
      const isEmpAbsent = relevantAbsences.some(
        (a) => a.employeeId === emp.id && a.startDate <= date && date <= a.endDate,
      );
      if (isEmpAbsent) {
        absentCount += 1;
      }
    }

    const presentCount = Math.max(0, scheduledToday.length - absentCount);
    const required = Math.min(settings.minPresentEmployees, scheduledToday.length);
    if (presentCount < required) {
      minPresentViolationDays.push({ date, presentCount, required });
    }
  }

  const warnings: ConflictWarning[] = [];

  if (substituteConflicts.length > 0 && candidate.substituteEmployeeId) {
    const subName = employeeMap.get(candidate.substituteEmployeeId)?.name ?? 'Vertretung';
    warnings.push({
      code: 'substitute_absent',
      severity: 'warning',
      message: `Die gewählte Vertretung (${subName}) ist im gewählten Zeitraum selbst abwesend.`,
      relatedEmployeeIds: [candidate.substituteEmployeeId],
    });
  }

  if (overlappingAbsences.length > 0) {
    const names = [
      ...new Set(
        overlappingAbsences
          .map((a) => employeeMap.get(a.employeeId)?.name)
          .filter((n): n is string => Boolean(n)),
      ),
    ];
    warnings.push({
      code: 'overlap',
      severity: 'info',
      message: `Überschneidung mit Abwesenheit von: ${names.join(', ')}.`,
      relatedEmployeeIds: [...new Set(overlappingAbsences.map((a) => a.employeeId))],
    });
  }

  if (minPresentViolationDays.length > 0) {
    const lowest = minPresentViolationDays.reduce((min, cur) =>
      cur.presentCount < min.presentCount ? cur : min,
    );
    warnings.push({
      code: 'min_staffing',
      severity: 'warning',
      message: `Mindestbesetzung (${settings.minPresentEmployees}) an ${minPresentViolationDays.length} Tag(en) unterschritten (Minimum: ${lowest.presentCount} anwesend).`,
      dates: minPresentViolationDays.map((d) => d.date),
    });
  }

  return {
    overlappingAbsences,
    substituteConflicts,
    minPresentViolationDays,
    warnings,
  };
}

/**
 * Counts how many active employees are present on a specific date.
 */
export function getDayPresenceSummary(
  date: string,
  employees: Employee[],
  absences: Absence[],
  state: FederalState = 'DE-RP',
): { scheduled: number; present: number; isHoliday: boolean; holidayName: string | null } {
  const year = Number(date.slice(0, 4));
  const holiday = getGermanHolidays(year, state).find((h) => h.date === date) ?? null;
  if (holiday) {
    return { scheduled: 0, present: 0, isHoliday: true, holidayName: holiday.name };
  }

  const isoWeekday = getIsoWeekday(date);
  const activeScheduled = employees.filter((e) => e.isActive && e.workingDays.includes(isoWeekday));
  let absentCount = 0;

  for (const emp of activeScheduled) {
    const isAbsent = absences.some(
      (a) =>
        a.employeeId === emp.id &&
        (a.status === 'approved' || a.status === 'pending') &&
        a.type !== 'remote' &&
        a.startDate <= date &&
        date <= a.endDate,
    );
    if (isAbsent) {
      absentCount += 1;
    }
  }

  return {
    scheduled: activeScheduled.length,
    present: Math.max(0, activeScheduled.length - absentCount),
    isHoliday: false,
    holidayName: null,
  };
}
