import { useMemo } from 'react';
import { ArrowRight, CalendarClock, Home } from 'lucide-react';
import { addDaysIso, enumerateDateRange, getIsoWeekday } from '../../shared/holidays';
import {
  buildHolidayMapForDates,
  getIsoWeekMonday,
  getIsoWeekNumber,
  resolveEffectiveShift,
} from '../../shared/shifts';
import type { Absence, Employee, ShiftPlanData, TeamSettings } from '../../shared/types';
import { ABSENCE_BADGE_STYLES, WEEKDAY_SHORT_DE, getTodayIsoLocal } from '../lib/format';

interface MyWeekShiftsCardProps {
  currentUser: Employee;
  shifts: ShiftPlanData;
  absences: Absence[];
  settings: TeamSettings;
  onOpenShiftPlan: () => void;
}

export function MyWeekShiftsCard({
  currentUser,
  shifts,
  absences,
  settings,
  onOpenShiftPlan,
}: MyWeekShiftsCardProps) {
  const todayIso = getTodayIsoLocal();
  const weekMonday = getIsoWeekMonday(todayIso);
  const weekSunday = addDaysIso(weekMonday, 6);
  const weekNumber = getIsoWeekNumber(todayIso);

  const weekDates = useMemo(
    () => enumerateDateRange(weekMonday, weekSunday),
    [weekMonday, weekSunday],
  );

  const holidayMap = useMemo(
    () => buildHolidayMapForDates(weekDates, settings.defaultState),
    [weekDates, settings.defaultState],
  );

  const templateMap = useMemo(
    () => new Map(shifts.templates.map((t) => [t.id, t])),
    [shifts.templates],
  );

  const assignmentMap = useMemo(() => {
    const map = new Map<string, (typeof shifts.assignments)[number]>();
    for (const a of shifts.assignments) {
      if (a.employeeId === currentUser.id) {
        map.set(a.date, a);
      }
    }
    return map;
  }, [shifts.assignments, currentUser.id]);

  return (
    <section className="rounded-2xl border border-[#DDE3EC] bg-white p-5 shadow-xs">
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EBF2FA] text-[#004B9B]">
            <CalendarClock className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#003B7A]">
              Meine Schichten diese Woche · KW {weekNumber}
            </h2>
            <p className="text-xs text-slate-500">
              {weekMonday.slice(8, 10)}.{weekMonday.slice(5, 7)}. – {weekSunday.slice(8, 10)}.
              {weekSunday.slice(5, 7)}.{weekSunday.slice(0, 4)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenShiftPlan}
          className="inline-flex items-center gap-1 rounded-xl border border-[#DDE3EC] bg-white px-3 py-1.5 text-xs font-semibold text-[#004B9B] hover:bg-slate-50"
        >
          Zum Schichtplan
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-7">
        {weekDates.map((date) => {
          const weekday = getIsoWeekday(date);
          const isToday = date === todayIso;
          const isWeekend = weekday === 6 || weekday === 7;
          const assignment = assignmentMap.get(date) ?? null;
          const effective = resolveEffectiveShift(
            date,
            currentUser.id,
            assignment,
            templateMap,
            absences,
            settings,
            holidayMap,
          );

          return (
            <div
              key={date}
              onClick={onOpenShiftPlan}
              className={`cursor-pointer rounded-xl border p-2.5 transition hover:border-[#004B9B]/50 ${
                isToday
                  ? 'border-[#004B9B] bg-[#EBF2FA]/50 ring-1 ring-[#004B9B]/20'
                  : isWeekend
                    ? 'border-[#DDE3EC]/70 bg-slate-50/80'
                    : 'border-[#DDE3EC] bg-white'
              }`}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className={`font-bold ${isToday ? 'text-[#004B9B]' : 'text-slate-600'}`}>
                  {WEEKDAY_SHORT_DE[weekday]} {date.slice(8, 10)}.
                </span>
                {effective.blockInfo.isRemote && (
                  <span
                    className="inline-flex items-center gap-0.5 rounded bg-[#60ACE3] px-1 py-0.5 text-[9px] font-bold text-white"
                    title="Homeoffice"
                  >
                    <Home className="h-2.5 w-2.5" />
                    HO
                  </span>
                )}
              </div>

              <div className="mt-2">
                {effective.blockInfo.reason === 'holiday' ? (
                  <span className="inline-block rounded-md bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-800">
                    Feiertag
                  </span>
                ) : effective.blockInfo.reason === 'absence' && effective.blockInfo.absence ? (
                  <span
                    className={`inline-block rounded-md px-2 py-1 text-[10px] font-bold ${
                      ABSENCE_BADGE_STYLES[effective.blockInfo.absence.type].bar
                    }`}
                  >
                    {effective.blockInfo.label}
                  </span>
                ) : effective.status === 'active' ? (
                  <div>
                    <span
                      className="inline-block rounded-md px-2 py-0.5 text-[11px] font-bold text-white"
                      style={{ backgroundColor: effective.color ?? '#004B9B' }}
                    >
                      {effective.shortCode}
                    </span>
                    <div className="mt-1 text-[10px] font-medium text-slate-600">
                      {effective.startTime}–{effective.endTime}
                    </div>
                  </div>
                ) : (
                  <span className="text-[11px] text-slate-400">Frei</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
