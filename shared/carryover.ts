import { calculateVacationBalance } from './holidays.js';
import type { Absence, Employee, TeamSettings } from './types.js';

export interface CarryoverPreviewItem {
  employeeId: string;
  employeeName: string;
  teamId?: string;
  currentCarryoverDays: number;
  remainingDays: number;
  suggestedCarryoverDays: number;
  wasCapped: boolean;
}

/**
 * Calculates the year-end vacation carryover preview for all active employees.
 * Negative remaining days are clamped to 0. If maxCarryoverDays is provided (>= 0),
 * suggestedCarryoverDays is capped accordingly.
 */
export function calculateYearEndCarryoverPreview(
  employees: Employee[],
  absences: Absence[],
  fromYear: number,
  settings: TeamSettings,
  maxCarryoverDays?: number | null,
): CarryoverPreviewItem[] {
  const hasCap =
    typeof maxCarryoverDays === 'number' &&
    Number.isFinite(maxCarryoverDays) &&
    maxCarryoverDays >= 0;

  return [...employees]
    .filter((e) => e.isActive)
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
    .map((emp) => {
      const balance = calculateVacationBalance(emp, absences, fromYear, settings);
      const rawRemaining = Math.max(0, Math.round(balance.remainingDays * 10) / 10);
      const suggested = hasCap ? Math.min(rawRemaining, maxCarryoverDays) : rawRemaining;

      return {
        employeeId: emp.id,
        employeeName: emp.name,
        teamId: emp.teamId,
        currentCarryoverDays: emp.carryoverDays,
        remainingDays: rawRemaining,
        suggestedCarryoverDays: Math.round(suggested * 10) / 10,
        wasCapped: hasCap && rawRemaining > maxCarryoverDays,
      };
    });
}
