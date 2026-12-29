import type { FederalState } from './types.js';

export interface SchoolHolidayPeriod {
  name: string;
  startDate: string; // YYYY-MM-DD (inclusive)
  endDate: string; // YYYY-MM-DD (inclusive)
}

/**
 * Offizielle Schulferien Rheinland-Pfalz (DE-RP) laut KMK / Ministerium für Bildung RLP.
 * Hinweis: Daten sind jeweils einschließlich erstem und letztem Ferientag.
 */
const RLP_SCHOOL_HOLIDAYS: Record<number, SchoolHolidayPeriod[]> = {
  2025: [
    { name: 'Weihnachtsferien', startDate: '2025-01-01', endDate: '2025-01-08' },
    { name: 'Osterferien', startDate: '2025-04-14', endDate: '2025-04-25' },
    { name: 'Sommerferien', startDate: '2025-07-07', endDate: '2025-08-15' },
    { name: 'Herbstferien', startDate: '2025-10-13', endDate: '2025-10-24' },
    { name: 'Weihnachtsferien', startDate: '2025-12-22', endDate: '2025-12-31' },
  ],
  2026: [
    { name: 'Weihnachtsferien', startDate: '2026-01-01', endDate: '2026-01-07' },
    { name: 'Osterferien', startDate: '2026-03-30', endDate: '2026-04-10' },
    { name: 'Sommerferien', startDate: '2026-06-29', endDate: '2026-08-07' },
    { name: 'Herbstferien', startDate: '2026-10-05', endDate: '2026-10-16' },
    { name: 'Weihnachtsferien', startDate: '2026-12-23', endDate: '2026-12-31' },
  ],
  2027: [
    { name: 'Weihnachtsferien', startDate: '2027-01-01', endDate: '2027-01-08' },
    { name: 'Osterferien', startDate: '2027-03-22', endDate: '2027-04-02' },
    { name: 'Sommerferien', startDate: '2027-06-28', endDate: '2027-08-06' },
    { name: 'Herbstferien', startDate: '2027-10-04', endDate: '2027-10-15' },
    { name: 'Weihnachtsferien', startDate: '2027-12-23', endDate: '2027-12-31' },
  ],
  2028: [
    { name: 'Weihnachtsferien', startDate: '2028-01-01', endDate: '2028-01-07' },
    { name: 'Osterferien', startDate: '2028-04-10', endDate: '2028-04-21' },
    { name: 'Sommerferien', startDate: '2028-07-03', endDate: '2028-08-11' },
    { name: 'Herbstferien', startDate: '2028-10-09', endDate: '2028-10-20' },
    { name: 'Weihnachtsferien', startDate: '2028-12-21', endDate: '2028-12-31' },
  ],
};

export function getSchoolHolidayPeriods(
  year: number,
  state: FederalState = 'DE-RP',
): SchoolHolidayPeriod[] {
  if (state !== 'DE-RP') return [];
  return RLP_SCHOOL_HOLIDAYS[year] ?? [];
}

/**
 * Returns a Map<YYYY-MM-DD, holidayName> for all school holiday dates in the given year.
 */
export function getSchoolHolidayMap(
  year: number,
  state: FederalState = 'DE-RP',
): Map<string, string> {
  const map = new Map<string, string>();
  const periods = getSchoolHolidayPeriods(year, state);

  for (const period of periods) {
    const [sy, sm, sd] = period.startDate.split('-').map(Number);
    const [ey, em, ed] = period.endDate.split('-').map(Number);
    const current = new Date(Date.UTC(sy, sm - 1, sd));
    const end = new Date(Date.UTC(ey, em - 1, ed));

    while (current <= end) {
      const yyyy = current.getUTCFullYear();
      const mm = String(current.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(current.getUTCDate()).padStart(2, '0');
      map.set(`${yyyy}-${mm}-${dd}`, period.name);
      current.setUTCDate(current.getUTCDate() + 1);
    }
  }

  return map;
}
