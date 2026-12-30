import {
  DEMO_ABSENCES,
  DEMO_AUDIT_LOGS,
  DEMO_EMPLOYEES,
  DEMO_PASSWORD,
  DEMO_SETTINGS,
  DEMO_TEAMS,
} from '../../api/_lib/seedData';
import {
  buildAbsenceHistory,
  diffAbsenceChanges,
  diffEmployeeChanges,
  diffSettingsChanges,
  diffTeamChanges,
} from '../../shared/history';
import { calculateAbsenceDays, evaluateConflicts } from '../../shared/holidays';
import {
  ABSENCE_TYPE_META,
  type Absence,
  type AbsenceHistoryEvent,
  type AbsenceStatus,
  type AbsenceType,
  type ApiHealthResponse,
  type AuditLogEntry,
  type ConflictWarning,
  type Employee,
  type IsoWeekday,
  type Role,
  type Team,
  type TeamSettings,
} from '../../shared/types';
import { formatDateRangeDe, formatDaysDe } from './format';

export type AppMode = 'postgres' | 'demo';

const STORAGE_KEY = 'urlaubsplanner_demo_state_v1';
const DEMO_USER_KEY = 'urlaubsplanner_demo_user_id_v1';

interface DemoStore {
  teams: Team[];
  employees: Employee[];
  absences: Absence[];
  settings: TeamSettings;
  auditLogs: AuditLogEntry[];
}

function loadDemoStore(): DemoStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoStore>;
      if (Array.isArray(parsed.employees) && Array.isArray(parsed.absences) && parsed.settings) {
        const hasTeams = Array.isArray(parsed.teams) && parsed.teams.length > 0;
        const teams: Team[] = hasTeams
          ? parsed.teams!
          : [
              {
                id: 'team-default',
                name: parsed.settings.teamName || 'Team Rheinland-Pfalz',
                description: 'Standard-Team',
                color: '#2563eb',
                minPresentEmployees: parsed.settings.minPresentEmployees ?? 2,
                createdAt: new Date().toISOString(),
              },
            ];
        const validTeamIds = new Set(teams.map((t) => t.id));
        const fallbackTeamId = teams[0].id;
        const employees = parsed.employees.map((e) => ({
          ...e,
          teamId: e.teamId && validTeamIds.has(e.teamId) ? e.teamId : fallbackTeamId,
        }));
        const auditLogs = Array.isArray(parsed.auditLogs)
          ? parsed.auditLogs
          : structuredClone(DEMO_AUDIT_LOGS);
        const migrated: DemoStore = {
          teams,
          employees,
          absences: parsed.absences,
          settings: parsed.settings,
          auditLogs,
        };
        if (!hasTeams) {
          saveDemoStore(migrated);
        }
        return migrated;
      }
    }
  } catch {
    // ignore storage errors
  }
  const initial: DemoStore = {
    teams: structuredClone(DEMO_TEAMS),
    employees: structuredClone(DEMO_EMPLOYEES),
    absences: structuredClone(DEMO_ABSENCES),
    settings: structuredClone(DEMO_SETTINGS),
    auditLogs: structuredClone(DEMO_AUDIT_LOGS),
  };
  saveDemoStore(initial);
  return initial;
}

function saveDemoStore(store: DemoStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage errors
  }
}

export function resetDemoStore(): DemoStore {
  const fresh: DemoStore = {
    teams: structuredClone(DEMO_TEAMS),
    employees: structuredClone(DEMO_EMPLOYEES),
    absences: structuredClone(DEMO_ABSENCES),
    settings: structuredClone(DEMO_SETTINGS),
    auditLogs: structuredClone(DEMO_AUDIT_LOGS),
  };
  saveDemoStore(fresh);
  return fresh;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || `Anfrage fehlgeschlagen (HTTP ${response.status}).`);
  }
  return data;
}

export async function detectBackendHealth(): Promise<ApiHealthResponse> {
  try {
    return await fetchJson<ApiHealthResponse>('/api/health');
  } catch {
    return {
      ok: true,
      mode: 'demo',
      defaultState: 'DE-RP',
      timestamp: new Date().toISOString(),
    };
  }
}

export async function fetchSessionUser(mode: AppMode): Promise<Employee | null> {
  if (mode === 'demo') {
    const store = loadDemoStore();
    const id = localStorage.getItem(DEMO_USER_KEY);
    if (!id) return null;
    return store.employees.find((e) => e.id === id && e.isActive) ?? null;
  }
  const res = await fetchJson<{ user: Employee | null }>('/api/auth');
  return res.user;
}

export async function loginUser(
  mode: AppMode,
  email: string,
  password: string,
): Promise<Employee> {
  if (mode === 'demo') {
    const store = loadDemoStore();
    const found = store.employees.find(
      (e) => e.email.toLowerCase() === email.trim().toLowerCase() && e.isActive,
    );
    if (!found || password !== DEMO_PASSWORD) {
      throw new Error('Ungültige Demo-Zugangsdaten (Passwort im Demo-Modus: "demo").');
    }
    localStorage.setItem(DEMO_USER_KEY, found.id);
    return found;
  }
  const res = await fetchJson<{ user: Employee }>('/api/auth', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return res.user;
}

export async function quickDemoLogin(employeeId: string): Promise<Employee> {
  const store = loadDemoStore();
  const found = store.employees.find((e) => e.id === employeeId && e.isActive) ?? store.employees[0];
  localStorage.setItem(DEMO_USER_KEY, found.id);
  return found;
}

export async function logoutUser(mode: AppMode): Promise<void> {
  if (mode === 'demo') {
    localStorage.removeItem(DEMO_USER_KEY);
    return;
  }
  await fetchJson('/api/auth', {
    method: 'POST',
    body: JSON.stringify({ action: 'logout' }),
  });
}

export async function changeOwnPassword(
  mode: AppMode,
  currentPassword: string,
  newPassword: string,
  currentUser: Employee,
): Promise<Employee> {
  if (mode === 'demo') {
    if (currentPassword !== DEMO_PASSWORD) {
      throw new Error('Das aktuelle Demo-Passwort ist nicht korrekt (Demo-Passwort: "demo").');
    }
    if (newPassword.length < 8) {
      throw new Error('Das neue Passwort muss mindestens 8 Zeichen lang sein.');
    }
    if (newPassword === currentPassword) {
      throw new Error('Das neue Passwort muss sich vom aktuellen Passwort unterscheiden.');
    }
    const store = loadDemoStore();
    const updatedUser: Employee = { ...currentUser, mustChangePassword: false };
    store.employees = store.employees.map((e) => (e.id === currentUser.id ? updatedUser : e));
    store.auditLogs = [
      {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        category: 'employee',
        action: 'employee_updated',
        timestamp: new Date().toISOString(),
        actorId: currentUser.id,
        actorName: currentUser.name,
        targetEmployeeId: currentUser.id,
        targetEmployeeName: currentUser.name,
        absenceId: null,
        summary: `Eigenes Passwort geändert: ${currentUser.name}`,
        details: ['Passwort per Self-Service aktualisiert (Demo-Modus)'],
        note: null,
      },
      ...store.auditLogs,
    ];
    saveDemoStore(store);
    return updatedUser;
  }

  const res = await fetchJson<{ ok: boolean; user: Employee }>('/api/auth', {
    method: 'POST',
    body: JSON.stringify({
      action: 'change_password',
      currentPassword,
      newPassword,
    }),
  });
  return res.user;
}

export async function adminResetPassword(
  mode: AppMode,
  employeeId: string,
  newPassword: string,
  requireChange: boolean,
  actor?: Employee,
): Promise<Employee> {
  if (mode === 'demo') {
    if (newPassword.length < 8) {
      throw new Error('Das neue Passwort muss mindestens 8 Zeichen lang sein.');
    }
    const store = loadDemoStore();
    const existing = store.employees.find((e) => e.id === employeeId);
    if (!existing) throw new Error('Mitarbeiter nicht gefunden.');
    const effectiveRequire = actor && actor.id === employeeId ? false : requireChange;
    const updated: Employee = { ...existing, mustChangePassword: effectiveRequire };
    store.employees = store.employees.map((e) => (e.id === employeeId ? updated : e));
    store.auditLogs = [
      {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        category: 'employee',
        action: 'employee_updated',
        timestamp: new Date().toISOString(),
        actorId: actor?.id ?? null,
        actorName: actor?.name ?? 'Admin',
        targetEmployeeId: updated.id,
        targetEmployeeName: updated.name,
        absenceId: null,
        summary: `Passwort durch Admin zurückgesetzt: ${updated.name}`,
        details: [
          'Passwort durch Administrator neu gesetzt (Demo-Modus)',
          ...(effectiveRequire ? ['Passwortwechsel beim nächsten Login angefordert'] : []),
        ],
        note: null,
      },
      ...store.auditLogs,
    ];
    saveDemoStore(store);
    return updated;
  }

  const res = await fetchJson<{ employee: Employee }>('/api/employees', {
    method: 'PATCH',
    body: JSON.stringify({
      action: 'reset_password',
      id: employeeId,
      password: newPassword,
      requireChange,
    }),
  });
  return res.employee;
}

export interface CalendarSubscriptionResult {
  feedUrl: string;
  webcalUrl: string;
  scope: 'all' | 'team' | 'employee';
  targetId: string;
}

export async function requestCalendarSubscription(
  mode: AppMode,
  options: {
    scope: 'all' | 'team' | 'employee';
    teamId?: string;
    employeeId?: string;
    includePending?: boolean;
  },
): Promise<CalendarSubscriptionResult> {
  if (mode === 'demo') {
    throw new Error(
      'Kalender-Abo-Links sind im Live-Betrieb verfügbar. Im Demo-Modus kannst du die .ics-Datei direkt herunterladen.',
    );
  }
  return fetchJson<CalendarSubscriptionResult>('/api/calendar', {
    method: 'POST',
    body: JSON.stringify(options),
  });
}

export async function applyYearEndCarryover(
  mode: AppMode,
  fromYear: number,
  toYear: number,
  entries: Array<{ employeeId: string; nextCarryoverDays: number }>,
  actor?: Employee,
): Promise<{ updatedCount: number; employees: Employee[] }> {
  if (mode === 'demo') {
    const store = loadDemoStore();
    const map = new Map(entries.map((e) => [e.employeeId, e.nextCarryoverDays]));
    const details: string[] = [];
    let updatedCount = 0;

    store.employees = store.employees.map((emp) => {
      const next = map.get(emp.id);
      if (next === undefined) return emp;
      const rounded = Math.max(0, Math.round(next * 10) / 10);
      updatedCount++;
      details.push(`${emp.name}: ${emp.carryoverDays} → ${rounded} Tage`);
      return { ...emp, carryoverDays: rounded };
    });

    if (updatedCount > 0) {
      store.auditLogs = [
        {
          id: `log-${crypto.randomUUID().slice(0, 8)}`,
          category: 'employee',
          action: 'employee_updated',
          timestamp: new Date().toISOString(),
          actorId: actor?.id ?? null,
          actorName: actor?.name ?? 'Admin',
          targetEmployeeId: null,
          targetEmployeeName: null,
          absenceId: null,
          summary: `Jahreswechsel ${fromYear} → ${toYear}: Resturlaub für ${updatedCount} Mitarbeiter übertragen`,
          details,
          note: null,
        },
        ...store.auditLogs,
      ];
    }
    saveDemoStore(store);
    return { updatedCount, employees: store.employees };
  }

  return fetchJson<{ updatedCount: number; employees: Employee[] }>('/api/employees', {
    method: 'PATCH',
    body: JSON.stringify({
      action: 'apply_carryover',
      fromYear,
      toYear,
      entries,
    }),
  });
}

export async function sendAdminTestEmail(
  mode: AppMode,
  recipient?: string,
): Promise<{ ok: boolean; provider: string; recipient: string; testOverrideActive: boolean }> {
  if (mode === 'demo') {
    throw new Error('Test-E-Mails sind nur im Live-Betrieb (mit konfiguriertem Mail-Provider) verfügbar.');
  }
  return fetchJson<{ ok: boolean; provider: string; recipient: string; testOverrideActive: boolean }>(
    '/api/settings',
    {
      method: 'POST',
      body: JSON.stringify({ action: 'test_email', recipient }),
    },
  );
}

export async function loadAppData(mode: AppMode): Promise<{
  teams: Team[];
  employees: Employee[];
  absences: Absence[];
  settings: TeamSettings;
  auditLogs: AuditLogEntry[];
}> {
  if (mode === 'demo') {
    return loadDemoStore();
  }
  const [teamRes, empRes, absRes, setRes] = await Promise.all([
    fetchJson<{ teams: Team[] }>('/api/teams'),
    fetchJson<{ employees: Employee[] }>('/api/employees'),
    fetchJson<{ absences: Absence[]; auditLogs?: AuditLogEntry[] }>('/api/absences'),
    fetchJson<{ settings: TeamSettings }>('/api/settings'),
  ]);
  return {
    teams: teamRes.teams,
    employees: empRes.employees,
    absences: absRes.absences,
    settings: setRes.settings,
    auditLogs: absRes.auditLogs ?? [],
  };
}

export interface CreateAbsenceInput {
  employeeId: string;
  type: AbsenceType;
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  substituteEmployeeId: string | null;
  note: string | null;
  autoApprove?: boolean;
}

export async function createAbsence(
  mode: AppMode,
  input: CreateAbsenceInput,
  currentUser: Employee,
): Promise<{ absence: Absence; warnings: ConflictWarning[] }> {
  if (mode === 'demo') {
    const store = loadDemoStore();
    const target = store.employees.find((e) => e.id === input.employeeId);
    if (!target) throw new Error('Mitarbeiter nicht gefunden.');

    const substituteEmp = input.substituteEmployeeId
      ? store.employees.find((e) => e.id === input.substituteEmployeeId)
      : null;

    const calc = calculateAbsenceDays({
      startDate: input.startDate,
      endDate: input.endDate,
      type: input.type,
      workingDays: target.workingDays,
      state: store.settings.defaultState,
      isHalfDay: input.isHalfDay,
      halfDayChristmasEve: store.settings.halfDayChristmasEve,
      halfDayNewYearsEve: store.settings.halfDayNewYearsEve,
    });

    const targetTeam = store.teams.find((t) => t.id === target.teamId);
    const conflictEmployees = targetTeam
      ? store.employees.filter((e) => e.teamId === targetTeam.id)
      : store.employees;
    const conflictSettings = targetTeam
      ? { ...store.settings, minPresentEmployees: targetTeam.minPresentEmployees }
      : store.settings;

    const conflicts = evaluateConflicts(
      {
        employeeId: input.employeeId,
        type: input.type,
        startDate: input.startDate,
        endDate: input.endDate,
        substituteEmployeeId: input.substituteEmployeeId,
      },
      conflictEmployees,
      store.absences,
      conflictSettings,
    );

    const status: AbsenceStatus =
      currentUser.role === 'admin' && input.autoApprove ? 'approved' : 'pending';
    const nowIso = new Date().toISOString();
    const id = `abs-${crypto.randomUUID().slice(0, 8)}`;
    const typeLabel = ABSENCE_TYPE_META[input.type].label;
    const rangeText = `${formatDateRangeDe(input.startDate, input.endDate)}${
      input.isHalfDay ? ' (½ Tag)' : ''
    }`;
    const trimmedNote = input.note?.trim() || null;

    const history: AbsenceHistoryEvent[] = [
      {
        id: `evt-${crypto.randomUUID().slice(0, 8)}`,
        action: 'created',
        timestamp: nowIso,
        actorId: currentUser.id,
        actorName: currentUser.name,
        summary: `${typeLabel} eingetragen (${rangeText}, Abzug: ${formatDaysDe(
          calc.deductedVacationDays,
        )})`,
        note: trimmedNote,
      },
    ];

    if (status === 'approved') {
      history.push({
        id: `evt-${crypto.randomUUID().slice(0, 8)}`,
        action: 'approved',
        timestamp: nowIso,
        actorId: currentUser.id,
        actorName: currentUser.name,
        summary: `Direkt freigegeben durch Admin (${typeLabel}, ${rangeText})`,
        note: null,
      });
    }

    const created: Absence = {
      id,
      employeeId: input.employeeId,
      type: input.type,
      status,
      startDate: input.startDate,
      endDate: input.endDate,
      isHalfDay: input.isHalfDay,
      deductedDays: calc.deductedVacationDays,
      substituteEmployeeId: input.substituteEmployeeId,
      note: trimmedNote,
      adminNote: null,
      decidedBy: status === 'approved' ? currentUser.id : null,
      decidedAt: status === 'approved' ? nowIso : null,
      createdAt: nowIso,
      history,
    };

    const details = [
      `Art: ${typeLabel}`,
      `Zeitraum: ${rangeText}`,
      `Urlaubsabzug: ${formatDaysDe(calc.deductedVacationDays)}`,
      ...(substituteEmp ? [`Vertretung: ${substituteEmp.name}`] : []),
    ];

    const newLogs: AuditLogEntry[] = [
      {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        category: 'absence',
        action: 'absence_created',
        timestamp: nowIso,
        actorId: currentUser.id,
        actorName: currentUser.name,
        targetEmployeeId: target.id,
        targetEmployeeName: target.name,
        absenceId: id,
        summary: `${typeLabel} für ${target.name} eingetragen`,
        details,
        note: trimmedNote,
      },
    ];

    if (status === 'approved') {
      newLogs.push({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        category: 'absence',
        action: 'absence_approved',
        timestamp: nowIso,
        actorId: currentUser.id,
        actorName: currentUser.name,
        targetEmployeeId: target.id,
        targetEmployeeName: target.name,
        absenceId: id,
        summary: `${typeLabel} für ${target.name} direkt freigegeben`,
        details,
        note: null,
      });
    }

    store.absences = [...store.absences, created];
    store.auditLogs = [...newLogs, ...store.auditLogs];
    saveDemoStore(store);
    return { absence: created, warnings: conflicts.warnings };
  }

  return fetchJson<{ absence: Absence; warnings: ConflictWarning[] }>('/api/absences', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateAbsenceStatus(
  mode: AppMode,
  id: string,
  action: 'approve' | 'reject' | 'cancel',
  currentUser: Employee,
  adminNote?: string | null,
): Promise<Absence> {
  if (mode === 'demo') {
    const store = loadDemoStore();
    const idx = store.absences.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error('Antrag nicht gefunden.');
    const existing = store.absences[idx];
    const empMap = new Map(store.employees.map((e) => [e.id, e]));
    const targetEmp = empMap.get(existing.employeeId);

    const nextStatus: AbsenceStatus =
      action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'cancelled';
    const nowIso = new Date().toISOString();
    const typeLabel = ABSENCE_TYPE_META[existing.type].label;
    const rangeText = `${formatDateRangeDe(existing.startDate, existing.endDate)}${
      existing.isHalfDay ? ' (½ Tag)' : ''
    }`;
    const verb =
      nextStatus === 'approved'
        ? 'freigegeben'
        : nextStatus === 'rejected'
          ? 'abgelehnt'
          : 'storniert';
    const nextAdminNote = adminNote !== undefined ? adminNote : existing.adminNote;

    const previousHistory = buildAbsenceHistory(existing, empMap);
    const nextEvent: AbsenceHistoryEvent = {
      id: `evt-${crypto.randomUUID().slice(0, 8)}`,
      action: nextStatus,
      timestamp: nowIso,
      actorId: currentUser.id,
      actorName: currentUser.name,
      summary: `Antrag ${verb} (${typeLabel}, ${rangeText})`,
      note: nextStatus === 'cancelled' ? null : nextAdminNote,
    };

    const updated: Absence = {
      ...existing,
      status: nextStatus,
      adminNote: nextAdminNote,
      decidedBy: currentUser.id,
      decidedAt: nowIso,
      history: [...previousHistory, nextEvent],
    };

    store.absences[idx] = updated;
    store.auditLogs = [
      {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        category: 'absence',
        action:
          nextStatus === 'approved'
            ? 'absence_approved'
            : nextStatus === 'rejected'
              ? 'absence_rejected'
              : 'absence_cancelled',
        timestamp: nowIso,
        actorId: currentUser.id,
        actorName: currentUser.name,
        targetEmployeeId: existing.employeeId,
        targetEmployeeName: targetEmp?.name ?? 'Mitarbeiter',
        absenceId: existing.id,
        summary: `Antrag von ${targetEmp?.name ?? 'Mitarbeiter'} ${verb}`,
        details: [
          `Art: ${typeLabel}`,
          `Zeitraum: ${rangeText}`,
          `Urlaubsabzug: ${formatDaysDe(existing.deductedDays)}`,
        ],
        note: nextStatus === 'cancelled' ? null : nextAdminNote,
      },
      ...store.auditLogs,
    ];
    saveDemoStore(store);
    return updated;
  }

  const res = await fetchJson<{ absence: Absence }>('/api/absences', {
    method: 'PATCH',
    body: JSON.stringify({ id, action, adminNote }),
  });
  return res.absence;
}

export interface UpdateAbsenceInput {
  id: string;
  type: AbsenceType;
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  substituteEmployeeId: string | null;
  note: string | null;
  adminNote?: string | null;
  approveAfterUpdate?: boolean;
}

export async function updateAbsence(
  mode: AppMode,
  input: UpdateAbsenceInput,
  currentUser: Employee,
): Promise<{ absence: Absence; warnings: ConflictWarning[]; unchanged?: boolean }> {
  if (mode === 'demo') {
    const store = loadDemoStore();
    const idx = store.absences.findIndex((a) => a.id === input.id);
    if (idx === -1) throw new Error('Antrag nicht gefunden.');
    const existing = store.absences[idx];
    const isAdmin = currentUser.role === 'admin';
    const isOwnEditable =
      existing.employeeId === currentUser.id &&
      (existing.status === 'pending' || existing.status === 'approved');
    if (!isAdmin && !isOwnEditable) {
      throw new Error('Keine Berechtigung zum Bearbeiten dieses Eintrags.');
    }
    if (!input.startDate || !input.endDate || input.startDate > input.endDate) {
      throw new Error('Bitte einen gültigen Zeitraum angeben.');
    }

    const empMap = new Map(store.employees.map((e) => [e.id, e]));
    const owner = empMap.get(existing.employeeId);
    if (!owner) throw new Error('Zugehöriger Mitarbeiter nicht gefunden.');

    const nextIsHalfDay = input.startDate === input.endDate && Boolean(input.isHalfDay);
    const nextSubstituteEmployeeId = input.substituteEmployeeId || null;
    const nextNote = input.note?.trim() || null;
    const nextAdminNote = isAdmin
      ? input.adminNote !== undefined
        ? input.adminNote?.trim() || null
        : existing.adminNote
      : existing.adminNote;

    const calc = calculateAbsenceDays({
      startDate: input.startDate,
      endDate: input.endDate,
      type: input.type,
      workingDays: owner.workingDays,
      state: store.settings.defaultState,
      isHalfDay: nextIsHalfDay,
      halfDayChristmasEve: store.settings.halfDayChristmasEve,
      halfDayNewYearsEve: store.settings.halfDayNewYearsEve,
    });

    const targetTeam = store.teams.find((t) => t.id === owner.teamId);
    const conflictEmployees = targetTeam
      ? store.employees.filter((e) => e.teamId === targetTeam.id)
      : store.employees;
    const conflictSettings = targetTeam
      ? { ...store.settings, minPresentEmployees: targetTeam.minPresentEmployees }
      : store.settings;

    const conflicts = evaluateConflicts(
      {
        id: existing.id,
        employeeId: existing.employeeId,
        type: input.type,
        startDate: input.startDate,
        endDate: input.endDate,
        substituteEmployeeId: nextSubstituteEmployeeId,
      },
      conflictEmployees,
      store.absences,
      conflictSettings,
    );

    const hasFieldChanges =
      input.type !== existing.type ||
      input.startDate !== existing.startDate ||
      input.endDate !== existing.endDate ||
      nextIsHalfDay !== existing.isHalfDay ||
      nextSubstituteEmployeeId !== existing.substituteEmployeeId ||
      nextNote !== existing.note ||
      nextAdminNote !== existing.adminNote;
    const shouldApproveNow = isAdmin && Boolean(input.approveAfterUpdate) && existing.status !== 'approved';

    if (!hasFieldChanges && !shouldApproveNow) {
      return { absence: existing, warnings: conflicts.warnings, unchanged: true };
    }

    const nowIso = new Date().toISOString();
    let nextStatus: AbsenceStatus = existing.status;
    let nextDecidedBy: string | null = existing.decidedBy;
    let nextDecidedAt: string | null = existing.decidedAt;

    if (!isAdmin) {
      nextStatus = 'pending';
      nextDecidedBy = null;
      nextDecidedAt = null;
    } else if (shouldApproveNow) {
      nextStatus = 'approved';
      nextDecidedBy = currentUser.id;
      nextDecidedAt = nowIso;
    }

    const candidateAfter: Absence = {
      ...existing,
      type: input.type,
      status: nextStatus,
      startDate: input.startDate,
      endDate: input.endDate,
      isHalfDay: nextIsHalfDay,
      deductedDays: calc.deductedVacationDays,
      substituteEmployeeId: nextSubstituteEmployeeId,
      note: nextNote,
      adminNote: nextAdminNote,
      decidedBy: nextDecidedBy,
      decidedAt: nextDecidedAt,
    };

    const diffs = diffAbsenceChanges(existing, candidateAfter, empMap);
    const nextTypeLabel = ABSENCE_TYPE_META[input.type].label;
    const nextRangeText = `${formatDateRangeDe(input.startDate, input.endDate)}${
      nextIsHalfDay ? ' (½ Tag)' : ''
    }`;

    const previousHistory = buildAbsenceHistory(existing, empMap);
    const nextHistory = [...previousHistory];
    const newLogs: AuditLogEntry[] = [];

    if (hasFieldChanges) {
      const resetNotice = !isAdmin && existing.status === 'approved';
      nextHistory.push({
        id: `evt-${crypto.randomUUID().slice(0, 8)}`,
        action: 'updated',
        timestamp: nowIso,
        actorId: currentUser.id,
        actorName: currentUser.name,
        summary: resetNotice
          ? `Änderung beantragt (erneute Freigabe erforderlich): ${nextTypeLabel}, ${nextRangeText}`
          : `Eintrag bearbeitet (${nextTypeLabel}, ${nextRangeText})`,
        note: isAdmin ? nextAdminNote : nextNote,
      });
      newLogs.push({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        category: 'absence',
        action: 'absence_updated',
        timestamp: nowIso,
        actorId: currentUser.id,
        actorName: currentUser.name,
        targetEmployeeId: existing.employeeId,
        targetEmployeeName: owner.name,
        absenceId: existing.id,
        summary: resetNotice
          ? `Änderung an genehmigtem Antrag von ${owner.name} beantragt`
          : `Antrag von ${owner.name} bearbeitet`,
        details: diffs,
        note: isAdmin ? nextAdminNote : nextNote,
      });
    }

    if (shouldApproveNow) {
      nextHistory.push({
        id: `evt-${crypto.randomUUID().slice(0, 8)}`,
        action: 'approved',
        timestamp: nowIso,
        actorId: currentUser.id,
        actorName: currentUser.name,
        summary: `Antrag freigegeben (${nextTypeLabel}, ${nextRangeText})`,
        note: nextAdminNote,
      });
      newLogs.push({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        category: 'absence',
        action: 'absence_approved',
        timestamp: nowIso,
        actorId: currentUser.id,
        actorName: currentUser.name,
        targetEmployeeId: existing.employeeId,
        targetEmployeeName: owner.name,
        absenceId: existing.id,
        summary: `Antrag von ${owner.name} freigegeben`,
        details: [
          `Art: ${nextTypeLabel}`,
          `Zeitraum: ${nextRangeText}`,
          `Urlaubsabzug: ${formatDaysDe(calc.deductedVacationDays)}`,
        ],
        note: nextAdminNote,
      });
    }

    const updated: Absence = {
      ...candidateAfter,
      history: nextHistory,
    };

    store.absences[idx] = updated;
    store.auditLogs = [...newLogs, ...store.auditLogs];
    saveDemoStore(store);
    return { absence: updated, warnings: conflicts.warnings };
  }

  return fetchJson<{ absence: Absence; warnings: ConflictWarning[]; unchanged?: boolean }>(
    '/api/absences',
    {
      method: 'PATCH',
      body: JSON.stringify({ action: 'update', ...input }),
    },
  );
}

export interface UpsertEmployeeInput {
  id?: string;
  name: string;
  email: string;
  password?: string;
  role: Role;
  teamId: string;
  department: string;
  position: string;
  annualAllowance: number;
  carryoverDays: number;
  workingDays: IsoWeekday[];
  color: string;
  isActive?: boolean;
}

export async function upsertEmployee(
  mode: AppMode,
  input: UpsertEmployeeInput,
  actor?: Employee,
): Promise<Employee> {
  if (mode === 'demo') {
    const store = loadDemoStore();
    const teamNameMap = new Map(store.teams.map((t) => [t.id, t.name]));
    const fallbackTeamId = store.teams[0]?.id ?? 'team-default';
    const nextTeamId = input.teamId && teamNameMap.has(input.teamId) ? input.teamId : fallbackTeamId;
    const nowIso = new Date().toISOString();

    if (input.id) {
      const idx = store.employees.findIndex((e) => e.id === input.id);
      if (idx === -1) throw new Error('Mitarbeiter nicht gefunden.');
      const before = store.employees[idx];
      const updated: Employee = {
        ...before,
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        role: input.role,
        teamId: nextTeamId,
        department: input.department.trim() || 'Team',
        position: input.position.trim() || 'Mitarbeiter/in',
        annualAllowance: Number(input.annualAllowance),
        carryoverDays: Number(input.carryoverDays),
        workingDays: [...input.workingDays].sort((a, b) => a - b),
        color: input.color,
        isActive: input.isActive ?? before.isActive,
      };
      store.employees[idx] = updated;
      const diffs = diffEmployeeChanges(before, updated, teamNameMap);
      if (diffs.length > 0) {
        store.auditLogs = [
          {
            id: `log-${crypto.randomUUID().slice(0, 8)}`,
            category: 'employee',
            action: 'employee_updated',
            timestamp: nowIso,
            actorId: actor?.id ?? null,
            actorName: actor?.name ?? 'Admin',
            targetEmployeeId: updated.id,
            targetEmployeeName: updated.name,
            absenceId: null,
            summary: `Mitarbeiterdaten geändert: ${updated.name}`,
            details: diffs,
            note: null,
          },
          ...store.auditLogs,
        ];
      }
      saveDemoStore(store);
      return updated;
    }

    const created: Employee = {
      id: `emp-${crypto.randomUUID().slice(0, 8)}`,
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      role: input.role,
      teamId: nextTeamId,
      department: input.department.trim() || 'Team',
      position: input.position.trim() || 'Mitarbeiter/in',
      annualAllowance: Number(input.annualAllowance),
      carryoverDays: Number(input.carryoverDays),
      workingDays: [...input.workingDays].sort((a, b) => a - b),
      color: input.color,
      isActive: true,
      createdAt: nowIso,
    };
    store.employees = [...store.employees, created];
    store.auditLogs = [
      {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        category: 'employee',
        action: 'employee_created',
        timestamp: nowIso,
        actorId: actor?.id ?? null,
        actorName: actor?.name ?? 'Admin',
        targetEmployeeId: created.id,
        targetEmployeeName: created.name,
        absenceId: null,
        summary: `Mitarbeiter angelegt: ${created.name}`,
        details: [
          `Team: ${teamNameMap.get(nextTeamId) ?? nextTeamId}`,
          `Rolle: ${created.role === 'admin' ? 'Admin' : 'Mitarbeiter'}`,
          `Jahresurlaub: ${formatDaysDe(created.annualAllowance)}`,
          `Resturlaub: ${formatDaysDe(created.carryoverDays)}`,
        ],
        note: null,
      },
      ...store.auditLogs,
    ];
    saveDemoStore(store);
    return created;
  }

  const res = await fetchJson<{ employee: Employee }>('/api/employees', {
    method: input.id ? 'PATCH' : 'POST',
    body: JSON.stringify(input),
  });
  return res.employee;
}

export interface UpsertTeamInput {
  id?: string;
  name: string;
  description: string;
  color: string;
  minPresentEmployees: number;
  memberIds?: string[];
}

export async function upsertTeam(
  mode: AppMode,
  input: UpsertTeamInput,
  actor?: Employee,
): Promise<Team> {
  if (mode === 'demo') {
    const store = loadDemoStore();
    const nowIso = new Date().toISOString();
    const name = input.name.trim();
    if (!name) throw new Error('Bitte einen Teamnamen angeben.');

    if (input.id) {
      const idx = store.teams.findIndex((t) => t.id === input.id);
      if (idx === -1) throw new Error('Team nicht gefunden.');
      const before = store.teams[idx];
      const updated: Team = {
        ...before,
        name,
        description: input.description.trim(),
        color: input.color,
        minPresentEmployees: Math.max(0, Number(input.minPresentEmployees)),
      };
      store.teams[idx] = updated;

      const details = diffTeamChanges(before, updated);
      if (Array.isArray(input.memberIds)) {
        const nextSet = new Set(input.memberIds);
        const fallbackTeam = store.teams.find((t) => t.id !== updated.id);
        let added = 0;
        let removed = 0;
        store.employees = store.employees.map((emp) => {
          const selected = nextSet.has(emp.id);
          const wasMember = emp.teamId === updated.id;
          if (selected && !wasMember) {
            added += 1;
            return { ...emp, teamId: updated.id };
          }
          if (!selected && wasMember && fallbackTeam) {
            removed += 1;
            return { ...emp, teamId: fallbackTeam.id };
          }
          return emp;
        });
        if (added > 0) details.push(`Mitarbeiter hinzugefügt: ${added}`);
        if (removed > 0) details.push(`Mitarbeiter verschoben: ${removed}`);
      }

      if (details.length > 0) {
        store.auditLogs = [
          {
            id: `log-${crypto.randomUUID().slice(0, 8)}`,
            category: 'team',
            action: 'team_updated',
            timestamp: nowIso,
            actorId: actor?.id ?? null,
            actorName: actor?.name ?? 'Admin',
            targetEmployeeId: null,
            targetEmployeeName: null,
            absenceId: null,
            summary: `Team bearbeitet: ${updated.name}`,
            details,
            note: null,
          },
          ...store.auditLogs,
        ];
      }
      saveDemoStore(store);
      return updated;
    }

    const created: Team = {
      id: `team-${crypto.randomUUID().slice(0, 8)}`,
      name,
      description: input.description.trim(),
      color: input.color || '#2563eb',
      minPresentEmployees: Math.max(0, Number(input.minPresentEmployees ?? 1)),
      createdAt: nowIso,
    };
    store.teams = [...store.teams, created];

    const memberSet = new Set(input.memberIds ?? []);
    if (memberSet.size > 0) {
      store.employees = store.employees.map((emp) =>
        memberSet.has(emp.id) ? { ...emp, teamId: created.id } : emp,
      );
    }

    store.auditLogs = [
      {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        category: 'team',
        action: 'team_created',
        timestamp: nowIso,
        actorId: actor?.id ?? null,
        actorName: actor?.name ?? 'Admin',
        targetEmployeeId: null,
        targetEmployeeName: null,
        absenceId: null,
        summary: `Neues Team erstellt: ${created.name}`,
        details: [
          `Mindestbesetzung: ${created.minPresentEmployees} Personen`,
          ...(created.description ? [`Beschreibung: ${created.description}`] : []),
          ...(memberSet.size > 0 ? [`Zugewiesene Mitarbeiter: ${memberSet.size}`] : []),
        ],
        note: null,
      },
      ...store.auditLogs,
    ];
    saveDemoStore(store);
    return created;
  }

  const res = await fetchJson<{ team: Team }>('/api/teams', {
    method: input.id ? 'PATCH' : 'POST',
    body: JSON.stringify(input),
  });
  return res.team;
}

export async function deleteTeam(
  mode: AppMode,
  teamId: string,
  actor?: Employee,
): Promise<void> {
  if (mode === 'demo') {
    const store = loadDemoStore();
    if (store.teams.length <= 1) {
      throw new Error('Das letzte verbleibende Team kann nicht gelöscht werden.');
    }
    const target = store.teams.find((t) => t.id === teamId);
    if (!target) throw new Error('Team nicht gefunden.');
    const remainingTeams = store.teams.filter((t) => t.id !== teamId);
    const fallback = remainingTeams[0];

    store.teams = remainingTeams;
    store.employees = store.employees.map((emp) =>
      emp.teamId === teamId ? { ...emp, teamId: fallback.id } : emp,
    );
    store.auditLogs = [
      {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        category: 'team',
        action: 'team_deleted',
        timestamp: new Date().toISOString(),
        actorId: actor?.id ?? null,
        actorName: actor?.name ?? 'Admin',
        targetEmployeeId: null,
        targetEmployeeName: null,
        absenceId: null,
        summary: `Team gelöscht: ${target.name}`,
        details: [`Verbliebene Mitarbeiter verschoben nach: ${fallback.name}`],
        note: null,
      },
      ...store.auditLogs,
    ];
    saveDemoStore(store);
    return;
  }

  await fetchJson(`/api/teams?id=${encodeURIComponent(teamId)}`, {
    method: 'DELETE',
  });
}

export async function saveTeamSettings(
  mode: AppMode,
  next: Partial<TeamSettings>,
  actor?: Employee,
): Promise<TeamSettings> {
  if (mode === 'demo') {
    const store = loadDemoStore();
    const before = store.settings;
    const nowIso = new Date().toISOString();
    const updated: TeamSettings = {
      ...before,
      ...next,
      updatedAt: nowIso,
    };
    store.settings = updated;
    const diffs = diffSettingsChanges(before, updated);
    if (diffs.length > 0) {
      store.auditLogs = [
        {
          id: `log-${crypto.randomUUID().slice(0, 8)}`,
          category: 'settings',
          action: 'settings_updated',
          timestamp: nowIso,
          actorId: actor?.id ?? null,
          actorName: actor?.name ?? 'Admin',
          targetEmployeeId: null,
          targetEmployeeName: null,
          absenceId: null,
          summary: 'Team- & Feiertags-Einstellungen geändert',
          details: diffs,
          note: null,
        },
        ...store.auditLogs,
      ];
    }
    saveDemoStore(store);
    return updated;
  }
  const res = await fetchJson<{ settings: TeamSettings }>('/api/settings', {
    method: 'PATCH',
    body: JSON.stringify(next),
  });
  return res.settings;
}
