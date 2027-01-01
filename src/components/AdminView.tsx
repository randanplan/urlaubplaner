import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  CalendarRange,
  Check,
  Clock,
  Copy,
  FileSpreadsheet,
  KeyRound,
  Layers,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Settings,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  PASSWORD_MIN_LENGTH,
  generateTemporaryPassword,
  validateNewPassword,
} from '../../shared/authPolicy';
import { buildAnnualSummaryCsv } from '../../shared/csvExport';
import { calculateVacationBalance } from '../../shared/holidays';
import {
  FEDERAL_STATES,
  type Absence,
  type ApiHealthResponse,
  type Employee,
  type FederalState,
  type IsoWeekday,
  type Role,
  type ShiftTemplate,
  type Team,
  type TeamSettings,
} from '../../shared/types';
import type { AppMode, UpsertEmployeeInput, UpsertTeamInput } from '../lib/apiClient';
import {
  ALL_ISO_WEEKDAYS,
  WEEKDAY_SHORT_DE,
  formatDaysDe,
  formatWorkingDaysCompact,
  hexToRgba,
} from '../lib/format';
import { getNextTablistIndex } from '../lib/a11y';
import { CarryoverModal } from './CarryoverModal';
import { ModalOverlay } from './ModalOverlay';
import { ShiftTemplatesAdminSection } from './ShiftTemplatesAdminSection';

interface AdminViewProps {
  mode: AppMode;
  mailStatus?: ApiHealthResponse['mail'];
  teams: Team[];
  employees: Employee[];
  absences: Absence[];
  settings: TeamSettings;
  shiftTemplates: ShiftTemplate[];
  onSaveTeam: (input: UpsertTeamInput) => Promise<void>;
  onDeleteTeam: (teamId: string) => Promise<void>;
  onSaveEmployee: (input: UpsertEmployeeInput) => Promise<void>;
  onResetEmployeePassword: (
    employeeId: string,
    newPassword: string,
    requireChange: boolean,
  ) => Promise<void>;
  onApplyCarryover: (
    fromYear: number,
    toYear: number,
    entries: Array<{ employeeId: string; nextCarryoverDays: number }>,
  ) => Promise<void>;
  onSendTestEmail: (
    recipient?: string,
  ) => Promise<{ ok: boolean; provider: string; recipient: string; testOverrideActive: boolean }>;
  onSaveSettings: (next: Partial<TeamSettings>) => Promise<void>;
  onSaveShiftTemplate: (input: Omit<ShiftTemplate, 'id'> & { id?: string }) => Promise<void>;
  onDeleteShiftTemplate: (id: string) => Promise<void>;
  onResetDemo: () => void;
}

const COLOR_PRESETS = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2', '#e11d48'];

const POSITION_OPTIONS = [
  'Abteilungsleiter/in',
  'Gruppenleiter/in',
  'Mitarbeiter/in',
] as const;

type AdminTabId = 'employees' | 'teams' | 'shifts' | 'settings' | 'mail';

const ADMIN_TAB_ORDER: ReadonlyArray<{ id: AdminTabId; label: string }> = [
  { id: 'employees', label: 'Mitarbeiter' },
  { id: 'teams', label: 'Teams' },
  { id: 'shifts', label: 'Schichttypen' },
  { id: 'settings', label: 'Einstellungen' },
  { id: 'mail', label: 'E-Mail' },
];

const EMPTY_TEAM_FORM: UpsertTeamInput = {
  name: '',
  description: '',
  color: '#2563eb',
  minPresentEmployees: 1,
  memberIds: [],
};

export function AdminView({
  mode,
  mailStatus,
  teams,
  employees,
  absences,
  settings,
  shiftTemplates,
  onSaveTeam,
  onDeleteTeam,
  onSaveEmployee,
  onResetEmployeePassword,
  onApplyCarryover,
  onSendTestEmail,
  onSaveSettings,
  onSaveShiftTemplate,
  onDeleteShiftTemplate,
  onResetDemo,
}: AdminViewProps) {
  const currentYear = new Date().getUTCFullYear();
  const [activeAdminTab, setActiveAdminTab] = useState<AdminTabId>('employees');
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const employeeSectionRef = useRef<HTMLElement | null>(null);

  const handleAdminTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const currentIndex = ADMIN_TAB_ORDER.findIndex((t) => t.id === activeAdminTab);
    const nextIndex = getNextTablistIndex(currentIndex, ADMIN_TAB_ORDER.length, event.key);
    if (nextIndex === null) return;
    event.preventDefault();
    setActiveAdminTab(ADMIN_TAB_ORDER[nextIndex].id);
    const nextTabEl = tabRefs.current[nextIndex];
    nextTabEl?.focus();
    nextTabEl?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const defaultTeamId = teams[0]?.id ?? 'team-default';

  // Year-end carryover modal & mail notification settings state
  const [carryoverOpen, setCarryoverOpen] = useState(false);
  const [notifyOnNewRequest, setNotifyOnNewRequest] = useState(
    settings.notifyOnNewRequest !== false,
  );
  const [notifyOnDecision, setNotifyOnDecision] = useState(settings.notifyOnDecision !== false);
  const [notifySubstitute, setNotifySubstitute] = useState(settings.notifySubstitute !== false);
  const [notifyShiftSwap, setNotifyShiftSwap] = useState(settings.notifyShiftSwap !== false);
  const [savingMailPrefs, setSavingMailPrefs] = useState(false);
  const [sendingTestMail, setSendingTestMail] = useState(false);
  const [mailActionFeedback, setMailActionFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Team management state
  const [teamFormOpen, setTeamFormOpen] = useState(false);
  const [teamForm, setTeamForm] = useState<UpsertTeamInput>(EMPTY_TEAM_FORM);
  const [savingTeam, setSavingTeam] = useState(false);
  const [teamMessage, setTeamMessage] = useState<string | null>(null);

  // Admin password reset modal state
  const [resetTarget, setResetTarget] = useState<Employee | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [resetRequireChange, setResetRequireChange] = useState(true);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetCompletedPassword, setResetCompletedPassword] = useState<string | null>(null);
  const [copiedResetPw, setCopiedResetPw] = useState(false);

  const openPasswordReset = (emp: Employee) => {
    setResetTarget(emp);
    setResetPasswordValue(generateTemporaryPassword());
    setResetRequireChange(true);
    setResetError(null);
    setResetCompletedPassword(null);
    setCopiedResetPw(false);
  };

  const handlePasswordResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    const validation = validateNewPassword(resetPasswordValue);
    if (!validation.valid) {
      setResetError(validation.error ?? 'Ungültiges Passwort.');
      return;
    }
    setResetSubmitting(true);
    try {
      await onResetEmployeePassword(resetTarget.id, resetPasswordValue, resetRequireChange);
      setResetCompletedPassword(resetPasswordValue);
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : 'Passwort konnte nicht zurückgesetzt werden.',
      );
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleCopyResetPassword = async () => {
    if (!resetCompletedPassword) return;
    try {
      await navigator.clipboard.writeText(resetCompletedPassword);
      setCopiedResetPw(true);
      window.setTimeout(() => setCopiedResetPw(false), 2000);
    } catch {
      // Fallback: user can still select text manually
    }
  };

  // Employee management state
  const [teamFilterId, setTeamFilterId] = useState<string>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [empForm, setEmpForm] = useState<UpsertEmployeeInput>({
    name: '',
    email: '',
    password: '',
    role: 'employee',
    teamId: defaultTeamId,
    department: 'Betrieb',
    position: 'Mitarbeiter/in',
    annualAllowance: 30,
    carryoverDays: 0,
    workingDays: [1, 2, 3, 4, 5],
    color: '#2563eb',
  });
  const [savingEmp, setSavingEmp] = useState(false);
  const [empMessage, setEmpMessage] = useState<string | null>(null);

  // Settings state
  const [teamName, setTeamName] = useState(settings.teamName);
  const [defaultState, setDefaultState] = useState<FederalState>(settings.defaultState);
  const [minPresent, setMinPresent] = useState(settings.minPresentEmployees);
  const [halfXmas, setHalfXmas] = useState(settings.halfDayChristmasEve);
  const [halfNye, setHalfNye] = useState(settings.halfDayNewYearsEve);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);
  const [inlineCreateTeamOpen, setInlineCreateTeamOpen] = useState(false);
  const [inlineTeamName, setInlineTeamName] = useState('');
  const [inlineTeamDesc, setInlineTeamDesc] = useState('');
  const [inlineTeamMinPresent, setInlineTeamMinPresent] = useState(1);
  const [creatingInlineTeam, setCreatingInlineTeam] = useState(false);
  const [customOrgMode, setCustomOrgMode] = useState(false);

  const filteredEmployees = useMemo(() => {
    if (teamFilterId === 'all') return employees;
    return employees.filter((e) => (e.teamId ?? defaultTeamId) === teamFilterId);
  }, [employees, teamFilterId, defaultTeamId]);

  const openNewTeam = () => {
    setTeamForm({
      ...EMPTY_TEAM_FORM,
      color: COLOR_PRESETS[teams.length % COLOR_PRESETS.length],
      memberIds: [],
    });
    setTeamFormOpen(true);
    setTeamMessage(null);
  };

  const openEditTeam = (team: Team) => {
    const memberIds = employees
      .filter((e) => (e.teamId ?? defaultTeamId) === team.id)
      .map((e) => e.id);
    setTeamForm({
      id: team.id,
      name: team.name,
      description: team.description,
      color: team.color,
      minPresentEmployees: team.minPresentEmployees,
      memberIds,
    });
    setTeamFormOpen(true);
    setTeamMessage(null);
  };

  const toggleTeamMember = (empId: string) => {
    setTeamForm((prev) => {
      const current = prev.memberIds ?? [];
      const exists = current.includes(empId);
      return {
        ...prev,
        memberIds: exists ? current.filter((id) => id !== empId) : [...current, empId],
      };
    });
  };

  const handleTeamSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSavingTeam(true);
    setTeamMessage(null);
    try {
      await onSaveTeam(teamForm);
      setTeamFormOpen(false);
      setTeamMessage(teamForm.id ? 'Team wurde aktualisiert.' : 'Neues Team wurde erstellt.');
    } catch (err) {
      setTeamMessage(err instanceof Error ? err.message : 'Fehler beim Speichern des Teams.');
    } finally {
      setSavingTeam(false);
    }
  };

  const handleTeamDelete = async (team: Team) => {
    const memberCount = employees.filter((e) => (e.teamId ?? defaultTeamId) === team.id).length;
    const fallbackName = teams.find((t) => t.id !== team.id)?.name ?? 'ein anderes Team';
    const confirmMsg =
      memberCount > 0
        ? `Team „${team.name}“ wirklich löschen? ${memberCount} Mitarbeiter werden automatisch nach „${fallbackName}“ verschoben.`
        : `Team „${team.name}“ wirklich löschen?`;
    if (!window.confirm(confirmMsg)) return;
    setTeamMessage(null);
    try {
      await onDeleteTeam(team.id);
      if (teamFilterId === team.id) setTeamFilterId('all');
      setTeamMessage(`Team „${team.name}“ wurde gelöscht.`);
    } catch (err) {
      setTeamMessage(err instanceof Error ? err.message : 'Team konnte nicht gelöscht werden.');
    }
  };

  const openEditEmployee = (emp: Employee) => {
    setEmpForm({
      id: emp.id,
      name: emp.name,
      email: emp.email,
      password: '',
      role: emp.role,
      teamId: emp.teamId && teamMap.has(emp.teamId) ? emp.teamId : defaultTeamId,
      department: emp.department,
      position: emp.position,
      annualAllowance: emp.annualAllowance,
      carryoverDays: emp.carryoverDays,
      workingDays: emp.workingDays,
      color: emp.color,
      isActive: emp.isActive,
    });
    setActiveAdminTab('employees');
    setFormOpen(true);
    setEmpMessage(null);
    window.requestAnimationFrame(() => {
      employeeSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const openNewEmployee = (presetTeamId?: string) => {
    setEmpForm({
      name: '',
      email: '',
      password: '',
      role: 'employee',
      teamId: presetTeamId && teamMap.has(presetTeamId) ? presetTeamId : defaultTeamId,
      department: presetTeamId ? (teamMap.get(presetTeamId)?.name ?? 'Team') : 'Betrieb',
      position: 'Mitarbeiter/in',
      annualAllowance: 30,
      carryoverDays: 0,
      workingDays: [1, 2, 3, 4, 5],
      color: COLOR_PRESETS[employees.length % COLOR_PRESETS.length],
    });
    setActiveAdminTab('employees');
    setFormOpen(true);
    setEmpMessage(null);
    window.requestAnimationFrame(() => {
      employeeSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const toggleWorkingDay = (day: IsoWeekday) => {
    setEmpForm((prev) => {
      const exists = prev.workingDays.includes(day);
      const next = exists
        ? prev.workingDays.filter((d) => d !== day)
        : [...prev.workingDays, day].sort((a, b) => a - b);
      return { ...prev, workingDays: next.length > 0 ? next : prev.workingDays };
    });
  };

  const handleEmpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSavingEmp(true);
    setEmpMessage(null);
    try {
      await onSaveEmployee(empForm);
      setFormOpen(false);
      setEmpMessage('Mitarbeiterdaten wurden gespeichert.');
    } catch (err) {
      setEmpMessage(err instanceof Error ? err.message : 'Fehler beim Speichern.');
    } finally {
      setSavingEmp(false);
    }
  };

  const handleInlineCreateTeam = async () => {
    const trimmed = inlineTeamName.trim();
    if (!trimmed) {
      setSettingsMessage('Bitte einen Namen für das neue Team eingeben.');
      return;
    }
    setCreatingInlineTeam(true);
    setSettingsMessage(null);
    try {
      await onSaveTeam({
        name: trimmed,
        description: inlineTeamDesc.trim(),
        color: COLOR_PRESETS[teams.length % COLOR_PRESETS.length],
        minPresentEmployees: Math.max(0, Number(inlineTeamMinPresent)),
        memberIds: [],
      });
      setTeamName(trimmed);
      setInlineTeamName('');
      setInlineTeamDesc('');
      setInlineTeamMinPresent(1);
      setInlineCreateTeamOpen(false);
      setCustomOrgMode(false);
      setSettingsMessage(`Neues Team „${trimmed}“ wurde erstellt und ausgewählt.`);
    } catch (err) {
      setSettingsMessage(err instanceof Error ? err.message : 'Team konnte nicht erstellt werden.');
    } finally {
      setCreatingInlineTeam(false);
    }
  };

  const handleSettingsSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsMessage(null);
    try {
      await onSaveSettings({
        teamName,
        defaultState,
        minPresentEmployees: minPresent,
        halfDayChristmasEve: halfXmas,
        halfDayNewYearsEve: halfNye,
      });
      setSettingsMessage('Team- & Feiertags-Einstellungen gespeichert.');
    } catch (err) {
      setSettingsMessage(err instanceof Error ? err.message : 'Fehler beim Speichern.');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Sticky Admin Sub-Navigation Tabs */}
      <div className="sticky top-14 lg:top-16 z-10 bg-[#F4F6F9]/95 backdrop-blur py-1.5 -mt-1.5">
        <div
          role="tablist"
          aria-label="Admin-Bereiche"
          onKeyDown={handleAdminTabKeyDown}
          className="bg-white rounded-2xl border border-[#DDE3EC] shadow-xs px-2 flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {ADMIN_TAB_ORDER.map((tab, idx) => {
            const isSelected = activeAdminTab === tab.id;
            const Icon =
              tab.id === 'employees'
                ? Users
                : tab.id === 'teams'
                  ? Layers
                  : tab.id === 'shifts'
                    ? Clock
                    : tab.id === 'settings'
                      ? Settings
                      : Mail;
            const count =
              tab.id === 'employees'
                ? employees.length
                : tab.id === 'teams'
                  ? teams.length
                  : tab.id === 'shifts'
                    ? shiftTemplates.length
                    : null;

            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                id={`admin-tab-${tab.id}`}
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => {
                  setActiveAdminTab(tab.id);
                  tabRefs.current[idx]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
                className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-3 text-xs sm:text-sm font-semibold border-b-[3px] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#004B9B] ${
                  isSelected
                    ? 'border-[#004B9B] text-[#003B7A]'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-200'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
                {count !== null && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none ${
                      isSelected
                        ? 'bg-[#EBF2FA] text-[#003B7A]'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {count}
                  </span>
                )}
                {tab.id === 'mail' && (
                  <span
                    aria-hidden="true"
                    className={`w-2 h-2 rounded-full ${
                      mailStatus?.configured ? 'bg-emerald-500' : 'bg-amber-400'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Teams Management Section */}
      <div role="tabpanel" aria-labelledby="admin-tab-teams" hidden={activeAdminTab !== 'teams'}>
      <div className="ui-panel-enter">
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#004B9B]" />
            <h3 className="font-semibold text-slate-900">
              Teams verwalten ({teams.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={openNewTeam}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            Neues Team
          </button>
        </div>

        {teamMessage && (
          <div className="mx-5 mt-4 rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-blue-800">
            {teamMessage}
          </div>
        )}

        {teamFormOpen && (
          <form
            onSubmit={handleTeamSubmit}
            className="ui-panel-enter m-5 p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-slate-900 text-sm">
                {teamForm.id ? 'Team bearbeiten' : 'Neues Team erstellen'}
              </h4>
              <button
                type="button"
                onClick={() => setTeamFormOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Schließen
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Teamname</label>
                <input
                  required
                  value={teamForm.name}
                  onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })}
                  placeholder="z. B. Außendienst Nord"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Beschreibung (optional)
                </label>
                <input
                  value={teamForm.description}
                  onChange={(e) => setTeamForm({ ...teamForm, description: e.target.value })}
                  placeholder="z. B. Technik, Wartung & Bereitschaft"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Mindestbesetzung
                </label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  value={teamForm.minPresentEmployees}
                  onChange={(e) =>
                    setTeamForm({ ...teamForm, minPresentEmployees: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Team-Farbe</label>
              <div className="flex items-center gap-2">
                {COLOR_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setTeamForm({ ...teamForm, color: c })}
                    className={`w-6 h-6 rounded-full cursor-pointer ${
                      teamForm.color === c ? 'ring-2 ring-offset-2 ring-slate-900' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Mitarbeiter diesem Team zuweisen (bestehende Mitarbeiter direkt hinzufügen/verschieben)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1">
                {employees.map((emp) => {
                  const checked = (teamForm.memberIds ?? []).includes(emp.id);
                  const currentTeam = emp.teamId ? teamMap.get(emp.teamId) : undefined;
                  const fromOtherTeam = currentTeam && currentTeam.id !== teamForm.id;

                  return (
                    <label
                      key={emp.id}
                      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer transition ${
                        checked
                          ? 'bg-blue-50 border-blue-300 text-blue-950'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTeamMember(emp.id)}
                        className="mt-0.5 rounded border-slate-300 text-[#004B9B]"
                      />
                      <span className="min-w-0">
                        <span className="font-semibold block truncate">{emp.name}</span>
                        <span className="text-[11px] text-slate-500 block truncate">
                          {fromOtherTeam ? `aktuell: ${currentTeam.name}` : emp.department}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTeamFormOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 cursor-pointer"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={savingTeam}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingTeam ? 'Speichere…' : 'Team speichern'}
              </button>
            </div>
          </form>
        )}

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          {teams.map((team) => {
            const members = employees.filter((e) => (e.teamId ?? defaultTeamId) === team.id);
            return (
              <div
                key={team.id}
                style={{
                  borderLeft: `4px solid ${team.color}`,
                  backgroundColor: hexToRgba(team.color, 0.04),
                }}
                className="rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-bold text-slate-900 truncate">{team.name}</h4>
                      {team.description && (
                        <p className="text-xs text-slate-600 mt-0.5">{team.description}</p>
                      )}
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded-full">
                      Min. {team.minPresentEmployees} anwesend
                    </span>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-slate-500 mb-1.5">
                      {members.length} {members.length === 1 ? 'Mitarbeiter' : 'Mitarbeiter'}
                    </div>
                    {members.length === 0 ? (
                      <p className="text-xs text-slate-400 italic">Noch keine Mitarbeiter zugewiesen.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {members.map((m) => (
                          <span
                            key={m.id}
                            className="inline-flex items-center gap-1.5 text-[11px] font-medium bg-white border border-slate-200 text-slate-800 px-2 py-0.5 rounded-full"
                          >
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: m.color }}
                            />
                            {m.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/70">
                  <button
                    type="button"
                    onClick={() => openNewEmployee(team.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-[#004B9B]" />
                    Mitarbeiter
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditTeam(team)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Bearbeiten
                  </button>
                  {teams.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleTeamDelete(team)}
                      className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Löschen
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      </div>
      </div>

      {/* Employees Section */}
      <div role="tabpanel" aria-labelledby="admin-tab-employees" hidden={activeAdminTab !== 'employees'}>
      <div className="ui-panel-enter">
      <section
        ref={employeeSectionRef}
        className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#004B9B]" />
            <h3 className="font-semibold text-slate-900">
              Mitarbeiter, Arbeitszeitmodelle & Urlaubskontingente
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={teamFilterId}
              onChange={(e) => setTeamFilterId(e.target.value)}
              aria-label="Nach Team filtern"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="all">Alle Teams ({employees.length})</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({employees.filter((e) => (e.teamId ?? defaultTeamId) === t.id).length})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                const csv = buildAnnualSummaryCsv(
                  filteredEmployees,
                  absences,
                  teams,
                  currentYear,
                  settings,
                );
                const teamSuffix =
                  teamFilterId === 'all'
                    ? 'alle-teams'
                    : (teamMap.get(teamFilterId)?.name ?? 'team')
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-');
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `team-kalender-jahresuebersicht-${currentYear}-${teamSuffix}.csv`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
              }}
              title="Jahresübersicht für HR / Lohnbuchhaltung als Excel-CSV herunterladen"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DDE3EC] bg-white text-[#003B7A] text-xs font-semibold hover:bg-[#EEF4FB] cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#004B9B]" />
              Excel-Export {currentYear}
            </button>

            <button
              type="button"
              onClick={() => setCarryoverOpen(true)}
              title="Resturlaub am Jahresende berechnen und ins neue Jahr übertragen"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#FBBA00] bg-[#FFFBEB] text-[#7A5400] text-xs font-semibold hover:bg-[#FEF3C7] cursor-pointer"
            >
              <CalendarRange className="w-3.5 h-3.5 text-[#7A5400]" />
              Jahreswechsel
            </button>

            {mode === 'demo' && (
              <button
                type="button"
                onClick={onResetDemo}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Demo zurücksetzen
              </button>
            )}
            <button
              type="button"
              onClick={() => openNewEmployee(teamFilterId !== 'all' ? teamFilterId : undefined)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Mitarbeiter anlegen
            </button>
          </div>
        </div>

        {empMessage && (
          <div className="mx-5 mt-4 rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-blue-800">
            {empMessage}
          </div>
        )}

        {formOpen && (
          <form
            onSubmit={handleEmpSubmit}
            className="ui-panel-enter m-5 p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-slate-900 text-sm">
                {empForm.id ? 'Mitarbeiter bearbeiten' : 'Neuen Mitarbeiter anlegen'}
              </h4>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Schließen
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Name</label>
                <input
                  required
                  value={empForm.name}
                  onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">E-Mail</label>
                <input
                  required
                  type="email"
                  value={empForm.email}
                  onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {empForm.id ? 'Neues Passwort (optional)' : 'Start-Passwort'}
                </label>
                <input
                  type="password"
                  required={!empForm.id && mode === 'postgres'}
                  value={empForm.password ?? ''}
                  onChange={(e) => setEmpForm({ ...empForm, password: e.target.value })}
                  placeholder={empForm.id ? 'Unverändert lassen' : 'mind. 6 Zeichen'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Team</label>
                <select
                  value={empForm.teamId}
                  onChange={(e) => setEmpForm({ ...empForm, teamId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Rolle</label>
                <select
                  value={empForm.role}
                  onChange={(e) => setEmpForm({ ...empForm, role: e.target.value as Role })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="employee">Mitarbeiter</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Abteilung</label>
                <input
                  value={empForm.department}
                  onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="employee-position-select"
                  className="block text-xs font-medium text-slate-600 mb-1"
                >
                  Position
                </label>
                <select
                  id="employee-position-select"
                  value={empForm.position}
                  onChange={(e) => setEmpForm({ ...empForm, position: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                >
                  {empForm.position &&
                    !POSITION_OPTIONS.includes(
                      empForm.position as (typeof POSITION_OPTIONS)[number],
                    ) && <option value={empForm.position}>{empForm.position} (aktuell)</option>}
                  {POSITION_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Jahresurlaub (Tage)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={empForm.annualAllowance}
                  onChange={(e) =>
                    setEmpForm({ ...empForm, annualAllowance: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Resturlaub Vorjahr
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={empForm.carryoverDays}
                  onChange={(e) =>
                    setEmpForm({ ...empForm, carryoverDays: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Farbe</label>
                <div className="flex items-center gap-2 pt-1.5">
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEmpForm({ ...empForm, color: c })}
                      className={`w-6 h-6 rounded-full cursor-pointer ${
                        empForm.color === c ? 'ring-2 ring-offset-2 ring-slate-900' : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-600 mb-1.5">
                Arbeitstage (für Vollzeit & Teilzeit-Berechnung)
              </span>
              <div className="flex flex-wrap gap-2">
                {ALL_ISO_WEEKDAYS.map((day) => {
                  const active = empForm.workingDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleWorkingDay(day)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                        active
                          ? 'bg-[#004B9B] text-white border-[#004B9B]'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {WEEKDAY_SHORT_DE[day]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 cursor-pointer"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={savingEmp}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingEmp ? 'Speichere…' : 'Speichern'}
              </button>
            </div>
          </form>
        )}

        {/* Mobile employee cards */}
        <ul className="md:hidden divide-y divide-slate-100">
          {filteredEmployees.map((emp) => {
            const bal = calculateVacationBalance(emp, absences, currentYear, settings);
            const empTeam = teamMap.get(emp.teamId ?? defaultTeamId);
            return (
              <li key={emp.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: emp.color }}
                        aria-hidden="true"
                      />
                      <span className="font-semibold text-slate-900 truncate">{emp.name}</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">
                      {emp.email} · {emp.department} · {emp.position}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                      emp.role === 'admin'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {emp.role === 'admin' ? 'Admin' : 'Mitarbeiter'}
                  </span>
                </div>

                {empTeam && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: empTeam.color }}
                      aria-hidden="true"
                    />
                    {empTeam.name}
                  </span>
                )}

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2 text-xs">
                  <div>
                    <div className="text-[10px] font-medium text-slate-500 uppercase">
                      Arbeitszeit
                    </div>
                    <div className="font-semibold text-slate-800 mt-0.5">
                      {formatWorkingDaysCompact(emp.workingDays)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium text-slate-500 uppercase">
                      Anspruch {currentYear}
                    </div>
                    <div className="font-semibold text-slate-800 mt-0.5">
                      {formatDaysDe(bal.totalAllowance)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium text-slate-500 uppercase">
                      Verbleibend
                    </div>
                    <div className="font-bold text-emerald-700 mt-0.5">
                      {formatDaysDe(bal.remainingDays)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openPasswordReset(emp)}
                    aria-label={`Passwort zurücksetzen für ${emp.name}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                    Passwort
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditEmployee(emp)}
                    aria-label={`Bearbeiten: ${emp.name}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#BFD5EE] bg-[#EEF4FB] px-3 py-1.5 text-xs font-semibold text-[#003B7A] hover:bg-[#E2ECFA] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    Bearbeiten
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        {/* Tablet / Desktop table with sticky right action column */}
        <div
          role="region"
          aria-label="Mitarbeiterliste"
          tabIndex={0}
          className="hidden md:block overflow-x-auto timeline-scroll"
        >
          <table className="w-full text-sm border-separate border-spacing-0">
            <thead className="bg-slate-50 text-xs text-slate-500 uppercase tracking-wide">
              <tr>
                <th scope="col" className="text-left px-5 py-3 font-medium border-b border-slate-200/70">
                  Mitarbeiter
                </th>
                <th scope="col" className="text-left px-4 py-3 font-medium border-b border-slate-200/70">
                  Team
                </th>
                <th scope="col" className="text-left px-4 py-3 font-medium border-b border-slate-200/70">
                  Rolle
                </th>
                <th scope="col" className="text-left px-4 py-3 font-medium border-b border-slate-200/70">
                  Arbeitszeit
                </th>
                <th scope="col" className="text-right px-4 py-3 font-medium border-b border-slate-200/70 whitespace-nowrap">
                  Anspruch {currentYear}
                </th>
                <th scope="col" className="text-right px-4 py-3 font-medium border-b border-slate-200/70 whitespace-nowrap">
                  Verbleibend
                </th>
                <th
                  scope="col"
                  className="sticky right-0 z-20 bg-slate-50 text-right px-4 py-3 font-medium border-b border-l border-slate-200/70 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.12)]"
                >
                  Aktion
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredEmployees.map((emp) => {
                const bal = calculateVacationBalance(emp, absences, currentYear, settings);
                const empTeam = teamMap.get(emp.teamId ?? defaultTeamId);
                return (
                  <tr key={emp.id} className="group hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3 border-b border-slate-100">
                      <div className="font-medium text-slate-900 whitespace-nowrap">{emp.name}</div>
                      <div className="text-xs text-slate-500 whitespace-nowrap">
                        {emp.email} · {emp.department}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap border-b border-slate-100">
                      {empTeam ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: empTeam.color }}
                          />
                          {empTeam.name}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">–</span>
                      )}
                    </td>
                    <td className="px-4 py-3 border-b border-slate-100 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                          emp.role === 'admin'
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {emp.role === 'admin' ? 'Admin' : 'Mitarbeiter'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 border-b border-slate-100 whitespace-nowrap">
                      {formatWorkingDaysCompact(emp.workingDays)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 border-b border-slate-100 whitespace-nowrap">
                      {formatDaysDe(bal.totalAllowance)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700 border-b border-slate-100 whitespace-nowrap">
                      {formatDaysDe(bal.remainingDays)}
                    </td>
                    <td className="sticky right-0 z-10 bg-white group-hover:bg-slate-50 px-4 py-3 text-right whitespace-nowrap border-b border-l border-slate-100 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.12)] transition-colors">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => openPasswordReset(emp)}
                          aria-label={`Passwort zurücksetzen für ${emp.name}`}
                          title="Passwort zurücksetzen / Einmal-Passwort vergeben"
                          className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:underline cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                          Passwort
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditEmployee(emp)}
                          aria-label={`Bearbeiten: ${emp.name}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#004B9B] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          Bearbeiten
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      </div>
      </div>

      {/* Shift Templates Management */}
      <div role="tabpanel" aria-labelledby="admin-tab-shifts" hidden={activeAdminTab !== 'shifts'}>
      <div className="ui-panel-enter">
      <ShiftTemplatesAdminSection
        templates={shiftTemplates}
        onSaveTemplate={onSaveShiftTemplate}
        onDeleteTemplate={onDeleteShiftTemplate}
      />
      </div>
      </div>

      {/* Team & Holiday Settings */}
      <div role="tabpanel" aria-labelledby="admin-tab-settings" hidden={activeAdminTab !== 'settings'}>
      <div className="ui-panel-enter">
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
        <div className="flex items-center gap-2 mb-4">
          <Settings className="w-4 h-4 text-[#004B9B]" />
          <h3 className="font-semibold text-slate-900">Organisation & Feiertags-Einstellungen</h3>
        </div>

        <form onSubmit={handleSettingsSubmit} className="space-y-4 max-w-2xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="org-display-name-select"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Organisations- / Anzeigename
              </label>
              <select
                id="org-display-name-select"
                value={
                  inlineCreateTeamOpen
                    ? '__create_team__'
                    : customOrgMode
                      ? '__custom_name__'
                      : teamName
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__create_team__') {
                    setInlineCreateTeamOpen(true);
                    setCustomOrgMode(false);
                    setSettingsMessage(null);
                  } else if (val === '__custom_name__') {
                    setCustomOrgMode(true);
                    setInlineCreateTeamOpen(false);
                  } else {
                    setTeamName(val);
                    setInlineCreateTeamOpen(false);
                    setCustomOrgMode(false);
                  }
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              >
                {!teams.some((t) => t.name === teamName) && teamName && (
                  <option value={teamName}>{teamName} (aktuell)</option>
                )}
                {teams.map((t) => (
                  <option key={t.id} value={t.name}>
                    {t.name}
                  </option>
                ))}
                <option value="__create_team__">+ Weiteres Team erstellen…</option>
                <option value="__custom_name__">✎ Eigenen Namen eingeben…</option>
              </select>

              {customOrgMode && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="Eigener Organisationsname"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setCustomOrgMode(false)}
                    className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Fertig
                  </button>
                </div>
              )}

              {inlineCreateTeamOpen && (
                <div className="mt-2.5 rounded-xl bg-blue-50/70 border border-blue-200 p-3.5 space-y-2.5">
                  <div className="text-xs font-semibold text-blue-950">
                    Weiteres Team erstellen
                  </div>
                  <input
                    type="text"
                    value={inlineTeamName}
                    onChange={(e) => setInlineTeamName(e.target.value)}
                    placeholder="Teamname (z. B. Außendienst Nord)"
                    className="w-full rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-sm"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={inlineTeamDesc}
                      onChange={(e) => setInlineTeamDesc(e.target.value)}
                      placeholder="Beschreibung (optional)"
                      className="sm:col-span-2 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs"
                    />
                    <input
                      type="number"
                      min="0"
                      max="50"
                      value={inlineTeamMinPresent}
                      onChange={(e) => setInlineTeamMinPresent(Number(e.target.value))}
                      title="Mindestbesetzung"
                      aria-label="Mindestbesetzung"
                      className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setInlineCreateTeamOpen(false);
                        setInlineTeamName('');
                        setInlineTeamDesc('');
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Abbrechen
                    </button>
                    <button
                      type="button"
                      disabled={creatingInlineTeam}
                      onClick={handleInlineCreateTeam}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {creatingInlineTeam ? 'Erstelle…' : 'Team erstellen'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Standard-Bundesland (Feiertage)
              </label>
              <select
                value={defaultState}
                onChange={(e) => setDefaultState(e.target.value as FederalState)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {FEDERAL_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Globale Mindestbesetzung (bei „Alle Teams“)
              </label>
              <input
                type="number"
                min="0"
                max="50"
                value={minPresent}
                onChange={(e) => setMinPresent(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <p className="text-xs text-slate-500 mt-1">
                Pro Team gilt jeweils die eigene Mindestbesetzung oben.
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={halfXmas}
                onChange={(e) => setHalfXmas(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              Heiligabend (24.12.) als halben Urlaubstag (0,5) werten
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={halfNye}
                onChange={(e) => setHalfNye(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              Silvester (31.12.) als halben Urlaubstag (0,5) werten
            </label>
          </div>

          {settingsMessage && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
              {settingsMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#004B9B] text-white text-sm font-semibold hover:bg-[#003B7A] cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {savingSettings ? 'Speichere…' : 'Einstellungen speichern'}
          </button>
        </form>
      </section>
      </div>
      </div>

      {/* Email Notification Status (Resend & Microsoft 365 ready) */}
      <div role="tabpanel" aria-labelledby="admin-tab-mail" hidden={activeAdminTab !== 'mail'}>
      <div className="ui-panel-enter">
      <section className="bg-white rounded-2xl border border-[#DDE3EC] shadow-xs p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-[#004B9B]" />
            <h3 className="font-semibold text-slate-900">E-Mail-Benachrichtigungen</h3>
          </div>
          {mailStatus?.configured ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Aktiv ·{' '}
              {mailStatus.provider === 'microsoft365'
                ? 'Microsoft 365 (Graph API)'
                : mailStatus.provider === 'smtp'
                  ? 'Microsoft 365 / SMTP'
                  : 'Resend'}
              {mailStatus.testOverrideActive ? ' (Test-Umleitung aktiv)' : ''}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
              Bereit · Noch kein Mail-Key hinterlegt
            </span>
          )}
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          Automatischer Versand bei <strong>neuen Anträgen</strong> (an Admins),{' '}
          <strong>geänderten Anträgen</strong> (erneute Freigabe),{' '}
          <strong>Freigaben &amp; Ablehnungen</strong> (an den Mitarbeiter) sowie an die{' '}
          <strong>eingetragene Vertretung</strong>.
        </p>

        {/* Mail Trigger Toggles */}
        <div className="mt-4 space-y-2 rounded-xl bg-[#F4F6F9] border border-[#DDE3EC] p-3.5">
          <div className="text-xs font-semibold text-[#003B7A] mb-1">
            Aktive E-Mail-Auslöser
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={notifyOnNewRequest}
              onChange={(e) => setNotifyOnNewRequest(e.target.checked)}
              className="rounded border-slate-300 text-[#004B9B]"
            />
            Neue &amp; geänderte Anträge an Team-/System-Admins senden
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={notifyOnDecision}
              onChange={(e) => setNotifyOnDecision(e.target.checked)}
              className="rounded border-slate-300 text-[#004B9B]"
            />
            Freigaben &amp; Ablehnungen an den Antragsteller senden
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={notifySubstitute}
              onChange={(e) => setNotifySubstitute(e.target.checked)}
              className="rounded border-slate-300 text-[#004B9B]"
            />
            Info-Mail an die eingetragene Vertretung bei Freigabe senden
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={notifyShiftSwap}
              onChange={(e) => setNotifyShiftSwap(e.target.checked)}
              className="rounded border-slate-300 text-[#004B9B]"
            />
            Schichttausch-Anfragen (an Kollege), Zustimmungen (an Admins) &amp; Freigaben
          </label>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              disabled={savingMailPrefs}
              onClick={async () => {
                setSavingMailPrefs(true);
                setMailActionFeedback(null);
                try {
                  await onSaveSettings({
                    notifyOnNewRequest,
                    notifyOnDecision,
                    notifySubstitute,
                    notifyShiftSwap,
                  });
                  setMailActionFeedback({
                    type: 'ok',
                    text: 'E-Mail-Auslöser gespeichert.',
                  });
                } catch (err) {
                  setMailActionFeedback({
                    type: 'err',
                    text:
                      err instanceof Error
                        ? err.message
                        : 'Einstellungen konnten nicht gespeichert werden.',
                  });
                } finally {
                  setSavingMailPrefs(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {savingMailPrefs ? 'Speichere…' : 'Auslöser speichern'}
            </button>

            <button
              type="button"
              disabled={sendingTestMail || !mailStatus?.configured}
              onClick={async () => {
                setSendingTestMail(true);
                setMailActionFeedback(null);
                try {
                  const res = await onSendTestEmail();
                  setMailActionFeedback({
                    type: 'ok',
                    text: res.testOverrideActive
                      ? 'Test-E-Mail wurde über Resend an die Test-Umleitungsadresse versendet.'
                      : `Test-E-Mail erfolgreich an ${res.recipient} versendet.`,
                  });
                } catch (err) {
                  setMailActionFeedback({
                    type: 'err',
                    text:
                      err instanceof Error
                        ? err.message
                        : 'Test-E-Mail konnte nicht versendet werden.',
                  });
                } finally {
                  setSendingTestMail(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#004B9B] bg-white text-[#004B9B] text-xs font-semibold hover:bg-[#EEF4FB] cursor-pointer disabled:opacity-45"
            >
              <Send className="w-3.5 h-3.5" />
              {sendingTestMail ? 'Sende Test-Mail…' : 'Test-Mail senden'}
            </button>
          </div>

          {mailActionFeedback && (
            <div
              className={`mt-2 rounded-lg px-3 py-2 text-xs border ${
                mailActionFeedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              {mailActionFeedback.text}
            </div>
          )}
        </div>

        <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl bg-[#F4F6F9] border border-[#DDE3EC] p-3">
            <div className="font-semibold text-[#003B7A] mb-1">
              Variante 1 (vorübergehend): Resend
            </div>
            <p className="text-slate-600">
              In Vercel unter <em>Settings → Environment Variables</em>{' '}
              <code className="bg-white px-1 py-0.5 rounded border border-slate-200">
                RESEND_API_KEY
              </code>{' '}
              (und optional{' '}
              <code className="bg-white px-1 py-0.5 rounded border border-slate-200">
                MAIL_TEST_OVERRIDE_TO
              </code>
              ) eintragen.
            </p>
          </div>
          <div className="rounded-xl bg-[#F4F6F9] border border-[#DDE3EC] p-3">
            <div className="font-semibold text-[#003B7A] mb-1">
              Variante 2 (Ziel): Microsoft 365 Firmenpostfach
            </div>
            <p className="text-slate-600">
              Ohne Code-Änderung umschaltbar via{' '}
              <code className="bg-white px-1 py-0.5 rounded border border-slate-200">
                M365_TENANT_ID
              </code>{' '}
              / <code className="bg-white px-1 py-0.5 rounded border border-slate-200">M365_CLIENT_*</code>{' '}
              (Graph API) oder{' '}
              <code className="bg-white px-1 py-0.5 rounded border border-slate-200">
                SMTP_HOST=smtp.office365.com
              </code>
              .
            </p>
          </div>
        </div>
      </section>
      </div>
      </div>

      {/* Year-End Carryover Modal */}
      {carryoverOpen && (
        <CarryoverModal
          teams={teams}
          employees={employees}
          absences={absences}
          settings={settings}
          onClose={() => setCarryoverOpen(false)}
          onApply={onApplyCarryover}
        />
      )}

      {/* Admin Password Reset Modal */}
      {resetTarget && (
        <ModalOverlay
          onClose={() => setResetTarget(null)}
          labelledBy="admin-reset-password-title"
          backdropClassName="bg-slate-900/50"
          panelClassName="w-full max-w-md bg-white rounded-2xl border border-[#DDE3EC] shadow-xl overflow-hidden"
        >
            <div className="bg-[#003B7A] text-white px-5 py-4 flex items-center justify-between border-b-2 border-[#FBBA00]">
              <div className="flex items-center gap-2.5 min-w-0">
                <KeyRound className="w-5 h-5 text-[#FBBA00] shrink-0" />
                <div className="min-w-0">
                  <h3 id="admin-reset-password-title" className="text-sm font-bold truncate">
                    Passwort zurücksetzen
                  </h3>
                  <p className="text-[11px] text-blue-100/80 truncate">
                    {resetTarget.name} ({resetTarget.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                aria-label="Schließen"
                className="p-1.5 rounded-lg text-blue-100 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resetCompletedPassword ? (
              <div className="p-5 space-y-4">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900">
                  Das Passwort für <strong>{resetTarget.name}</strong> wurde neu gesetzt und eine
                  eventuelle Login-Sperre wurde aufgehoben.
                </div>

                <div>
                  <div className="text-xs font-semibold text-slate-700 mb-1.5">
                    Neues Einmal- / Start-Passwort (nur jetzt sichtbar):
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 rounded-lg bg-[#F4F6F9] border border-[#DDE3EC] px-3 py-2 text-sm font-mono font-bold text-[#003B7A] select-all">
                      {resetCompletedPassword}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyResetPassword}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] cursor-pointer shrink-0"
                    >
                      {copiedResetPw ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Kopiert
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Kopieren
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex justify-end pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="px-4 py-2 rounded-lg bg-[#003B7A] text-white text-xs font-semibold hover:bg-[#004B9B] cursor-pointer"
                  >
                    Fertig
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handlePasswordResetSubmit} className="p-5 space-y-4">
                <p className="text-xs text-slate-600">
                  Vergib ein neues temporäres Passwort. Eine bestehende Login-Sperre (nach
                  Fehlversuchen) wird dabei automatisch zurückgesetzt.
                </p>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Neues Passwort (mind. {PASSWORD_MIN_LENGTH} Zeichen)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      data-autofocus
                      required
                      minLength={PASSWORD_MIN_LENGTH}
                      value={resetPasswordValue}
                      onChange={(e) => setResetPasswordValue(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#004B9B]/30 focus:border-[#004B9B]"
                    />
                    <button
                      type="button"
                      onClick={() => setResetPasswordValue(generateTemporaryPassword())}
                      title="Neues sicheres Passwort generieren"
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Neu
                    </button>
                  </div>
                </div>

                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={resetRequireChange}
                    onChange={(e) => setResetRequireChange(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#004B9B]"
                  />
                  <span>
                    Mitarbeiter beim nächsten Login zum Ändern des Passworts auffordern
                  </span>
                </label>

                {resetError && (
                  <div
                    role="alert"
                    className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700"
                  >
                    {resetError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    disabled={resetSubmitting}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] transition cursor-pointer disabled:opacity-50"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    {resetSubmitting ? 'Setze zurück…' : 'Passwort zurücksetzen'}
                  </button>
                </div>
              </form>
            )}
        </ModalOverlay>
      )}
    </div>
  );
}
