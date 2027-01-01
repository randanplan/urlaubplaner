import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarClock,
  Database,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Plus,
  Settings,
  Users,
  X,
} from 'lucide-react';
import type {
  Absence,
  AuditLogEntry,
  Employee,
  ShiftGroupMode,
  ShiftPlanData,
  ShiftTemplate,
  Team,
  TeamSettings,
} from '../shared/types';
import {
  adminResetPassword,
  applyShiftRotation,
  applyYearEndCarryover,
  changeOwnPassword,
  createAbsence,
  createShiftSwapRequest,
  deleteShiftAssignment,
  deleteShiftGroup,
  deleteShiftTemplate,
  deleteTeam,
  detectBackendHealth,
  fetchSessionUser,
  loadAppData,
  loginUser,
  logoutUser,
  quickDemoLogin,
  resetDemoStore,
  respondShiftSwapRequest,
  saveTeamSettings,
  sendAdminTestEmail,
  updateAbsence,
  updateAbsenceStatus,
  upsertEmployee,
  upsertShiftAssignment,
  upsertShiftGroup,
  upsertShiftRotation,
  upsertShiftTemplate,
  upsertTeam,
  type AppMode,
  type CreateAbsenceInput,
  type UpdateAbsenceInput,
  type UpsertEmployeeInput,
  type UpsertShiftAssignmentInput,
  type UpsertTeamInput,
} from './lib/apiClient';
import { getInitials } from './lib/format';
import { AbsenceDetailModal } from './components/AbsenceDetailModal';
import { AbsenceModal } from './components/AbsenceModal';
import { AdminView } from './components/AdminView';
import { DachserLogo } from './components/DachserBrand';
import { DashboardView } from './components/DashboardView';
import { LoginView } from './components/LoginView';
import { ModalOverlay } from './components/ModalOverlay';
import { PasswordModal } from './components/PasswordModal';
import { ShiftPlanView } from './components/ShiftPlanView';
import { ShiftRotationModal } from './components/ShiftRotationModal';
import { ShiftSwapModal } from './components/ShiftSwapModal';
import { TeamCalendarView } from './components/TeamCalendarView';

type Tab = 'dashboard' | 'calendar' | 'shifts' | 'admin';

const EMPTY_SHIFTS: ShiftPlanData = {
  templates: [],
  groups: [],
  rotations: [],
  assignments: [],
  swapRequests: [],
};

export default function App() {
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<AppMode>('demo');
  const [currentUser, setCurrentUser] = useState<Employee | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [absences, setAbsences] = useState<Absence[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [settings, setSettings] = useState<TeamSettings | null>(null);
  const [shifts, setShifts] = useState<ShiftPlanData>(EMPTY_SHIFTS);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [dashboardSectionTab, setDashboardSectionTab] = useState<'requests' | 'history'>('requests');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [rotationModalOpen, setRotationModalOpen] = useState(false);
  const [swapModalState, setSwapModalState] = useState<{ open: boolean; prefillDate?: string }>({
    open: false,
  });
  const [modalPrefillDate, setModalPrefillDate] = useState<string | undefined>(undefined);
  const [selectedAbsenceModal, setSelectedAbsenceModal] = useState<{
    absenceId: string;
    startInEdit: boolean;
  } | null>(null);
  const [mailStatus, setMailStatus] = useState<
    { configured: boolean; provider: 'resend' | 'microsoft365' | 'smtp' | 'none'; testOverrideActive: boolean } | undefined
  >(undefined);
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const scheduleToastDismiss = useCallback(
    (toastId: number) => {
      clearToastTimer();
      toastTimerRef.current = window.setTimeout(() => {
        setToast((prev) => (prev?.id === toastId ? null : prev));
        toastTimerRef.current = null;
      }, 4000);
    },
    [clearToastTimer],
  );

  const showToast = useCallback(
    (message: string) => {
      toastSeqRef.current += 1;
      const nextId = toastSeqRef.current;
      setToast({ id: nextId, message });
      scheduleToastDismiss(nextId);
    },
    [scheduleToastDismiss],
  );

  const dismissToast = useCallback(() => {
    clearToastTimer();
    setToast(null);
  }, [clearToastTimer]);

  useEffect(() => () => clearToastTimer(), [clearToastTimer]);

  const refreshData = useCallback(async (targetMode: AppMode) => {
    const data = await loadAppData(targetMode);
    setTeams(data.teams);
    setEmployees(data.employees);
    setAbsences(data.absences);
    setAuditLogs(data.auditLogs);
    setSettings(data.settings);
    setShifts(data.shifts);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const health = await detectBackendHealth();
        if (!active) return;
        setMode(health.mode);
        setMailStatus(health.mail);
        const user = await fetchSessionUser(health.mode);
        if (!active) return;
        setCurrentUser(user);
        if (user) {
          await refreshData(health.mode);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshData]);

  const handleLogin = async (email: string, password: string) => {
    const user = await loginUser(mode, email, password);
    setCurrentUser(user);
    await refreshData(mode);
    setActiveTab('dashboard');
    setDashboardSectionTab('requests');
  };

  const handleQuickDemoLogin = async (employeeId: string) => {
    const user = await quickDemoLogin(employeeId);
    setCurrentUser(user);
    await refreshData('demo');
    setActiveTab('dashboard');
    setDashboardSectionTab('requests');
  };

  const handleLogout = async () => {
    await logoutUser(mode);
    setCurrentUser(null);
    setSelectedAbsenceModal(null);
    setMobileMenuOpen(false);
    setActiveTab('dashboard');
    setDashboardSectionTab('requests');
  };

  const handleNavigate = (tab: Tab, section?: 'requests' | 'history') => {
    setActiveTab(tab);
    if (section) {
      setDashboardSectionTab(section);
    } else if (tab === 'dashboard') {
      setDashboardSectionTab('requests');
    }
    setMobileMenuOpen(false);
  };

  const handleOpenNewModal = (prefillDate?: string) => {
    setModalPrefillDate(prefillDate);
    setModalOpen(true);
  };

  const handleOpenAbsenceDetail = (absence: Absence, startInEdit = false) => {
    setSelectedAbsenceModal({ absenceId: absence.id, startInEdit });
  };

  const handleCreateAbsence = async (input: CreateAbsenceInput) => {
    if (!currentUser) return;
    const res = await createAbsence(mode, input, currentUser);
    await refreshData(mode);
    if (res.warnings.length > 0) {
      showToast(`Gespeichert (${res.warnings.length} Hinweis/e zu Überschneidung/Besetzung).`);
    } else {
      showToast('Abwesenheit erfolgreich gespeichert.');
    }
  };

  const handleUpdateAbsence = async (input: UpdateAbsenceInput) => {
    if (!currentUser) return;
    const previous = absences.find((a) => a.id === input.id);
    const res = await updateAbsence(mode, input, currentUser);
    await refreshData(mode);
    if (res.unchanged) {
      showToast('Keine Änderungen vorgenommen.');
      return;
    }
    if (currentUser.role === 'admin' && input.approveAfterUpdate) {
      showToast('Eintrag bearbeitet und freigegeben.');
      return;
    }
    if (currentUser.role !== 'admin' && previous?.status === 'approved') {
      showToast('Änderung eingereicht – wartet auf erneute Freigabe durch Admin.');
      return;
    }
    if (res.warnings.length > 0) {
      showToast(`Änderungen gespeichert (${res.warnings.length} Hinweis/e).`);
    } else {
      showToast('Änderungen gespeichert.');
    }
  };

  const handleDecideAbsence = async (
    id: string,
    action: 'approve' | 'reject' | 'cancel',
    adminNote?: string | null,
  ) => {
    if (!currentUser) return;
    await updateAbsenceStatus(mode, id, action, currentUser, adminNote);
    await refreshData(mode);
    const label =
      action === 'approve'
        ? 'Antrag freigegeben.'
        : action === 'reject'
          ? 'Antrag abgelehnt.'
          : 'Antrag storniert.';
    showToast(label);
  };

  const handleSaveEmployee = async (input: UpsertEmployeeInput) => {
    const saved = await upsertEmployee(mode, input, currentUser ?? undefined);
    await refreshData(mode);
    if (currentUser && saved.id === currentUser.id) {
      setCurrentUser(saved);
    }
    showToast('Mitarbeiterdaten gespeichert.');
  };

  const handleChangeOwnPassword = async (currentPassword: string, newPassword: string) => {
    if (!currentUser) return;
    const updated = await changeOwnPassword(mode, currentPassword, newPassword, currentUser);
    await refreshData(mode);
    setCurrentUser(updated);
    showToast('Passwort erfolgreich geändert.');
  };

  const handleAdminResetPassword = async (
    employeeId: string,
    newPassword: string,
    requireChange: boolean,
  ) => {
    const updated = await adminResetPassword(
      mode,
      employeeId,
      newPassword,
      requireChange,
      currentUser ?? undefined,
    );
    await refreshData(mode);
    if (currentUser && updated.id === currentUser.id) {
      setCurrentUser(updated);
    }
    showToast(`Passwort für ${updated.name} zurückgesetzt.`);
  };

  const handleApplyCarryover = async (
    fromYear: number,
    toYear: number,
    entries: Array<{ employeeId: string; nextCarryoverDays: number }>,
  ) => {
    const res = await applyYearEndCarryover(
      mode,
      fromYear,
      toYear,
      entries,
      currentUser ?? undefined,
    );
    await refreshData(mode);
    showToast(
      `Jahreswechsel ${fromYear} → ${toYear}: Resturlaub für ${res.updatedCount} Mitarbeiter übertragen.`,
    );
  };

  const handleSendTestEmail = async (recipient?: string) => {
    const res = await sendAdminTestEmail(mode, recipient);
    showToast(
      res.testOverrideActive
        ? 'Test-E-Mail erfolgreich an Test-Empfänger gesendet.'
        : `Test-E-Mail erfolgreich an ${res.recipient} gesendet.`,
    );
    return res;
  };

  const handleSaveTeam = async (input: UpsertTeamInput) => {
    await upsertTeam(mode, input, currentUser ?? undefined);
    await refreshData(mode);
    showToast(input.id ? 'Team aktualisiert.' : 'Neues Team erstellt.');
  };

  const handleDeleteTeam = async (teamId: string) => {
    await deleteTeam(mode, teamId, currentUser ?? undefined);
    await refreshData(mode);
    showToast('Team gelöscht und Mitarbeiter verschoben.');
  };

  const handleSaveSettings = async (next: Partial<TeamSettings>) => {
    const saved = await saveTeamSettings(mode, next, currentUser ?? undefined);
    await refreshData(mode);
    setSettings(saved);
    showToast('Team-Einstellungen gespeichert.');
  };

  const handleResetDemo = () => {
    const fresh = resetDemoStore();
    setTeams(fresh.teams);
    setEmployees(fresh.employees);
    setAbsences(fresh.absences);
    setAuditLogs(fresh.auditLogs);
    setSettings(fresh.settings);
    setShifts(fresh.shifts);
    const updatedUser =
      fresh.employees.find((e) => e.id === currentUser?.id) ?? fresh.employees[0];
    setCurrentUser(updatedUser);
    showToast('Demo-Daten wurden zurückgesetzt.');
  };

  // Shift Plan Handlers
  const handleSaveShiftAssignment = async (input: UpsertShiftAssignmentInput) => {
    await upsertShiftAssignment(mode, input, currentUser ?? undefined);
    await refreshData(mode);
    showToast('Schicht gespeichert.');
  };

  const handleDeleteShiftAssignment = async (employeeId: string, date: string) => {
    await deleteShiftAssignment(mode, employeeId, date);
    await refreshData(mode);
    showToast('Schicht entfernt.');
  };

  const handleApplyShiftRotation = async (params: {
    startDate: string;
    endDate: string;
    preserveManual: boolean;
    teamId?: string;
  }) => {
    const res = await applyShiftRotation(mode, params, currentUser ?? undefined);
    await refreshData(mode);
    showToast(
      `Rotation ausgerollt: ${res.appliedCount} Schichten geplant (${res.skippedBlocked} Sperrtage übersprungen).`,
    );
  };

  const handleSaveShiftTemplate = async (input: Omit<ShiftTemplate, 'id'> & { id?: string }) => {
    await upsertShiftTemplate(mode, input, currentUser ?? undefined);
    await refreshData(mode);
    showToast('Schichttyp gespeichert.');
  };

  const handleDeleteShiftTemplate = async (id: string) => {
    await deleteShiftTemplate(mode, id);
    await refreshData(mode);
    showToast('Schichttyp gelöscht.');
  };

  const handleSaveShiftGroup = async (input: {
    id?: string;
    name: string;
    mode: ShiftGroupMode;
    primaryTemplateId: string;
    secondaryTemplateId: string | null;
    anchorWeekStart: string;
    memberEmployeeIds: string[];
  }) => {
    await upsertShiftGroup(mode, input, currentUser ?? undefined);
    await refreshData(mode);
    showToast('Backoffice-Schichtgruppe gespeichert.');
  };

  const handleDeleteShiftGroup = async (id: string) => {
    await deleteShiftGroup(mode, id);
    await refreshData(mode);
    showToast('Backoffice-Schichtgruppe gelöscht.');
  };

  const handleSaveShiftRotation = async (input: {
    employeeId: string;
    templateIds: string[];
    anchorWeekStart: string;
  }) => {
    await upsertShiftRotation(mode, input);
    await refreshData(mode);
    showToast('Standard-Rotation gespeichert.');
  };

  const handleCreateShiftSwap = async (input: {
    targetEmployeeId: string;
    requesterDate: string;
    targetDate: string;
    note?: string;
  }) => {
    if (!currentUser) return;
    await createShiftSwapRequest(mode, input, currentUser);
    await refreshData(mode);
    showToast('Schichttausch angefragt.');
  };

  const handleRespondShiftSwap = async (
    id: string,
    action: 'colleague_approve' | 'colleague_reject' | 'cancel' | 'admin_approve' | 'admin_reject',
    adminNote?: string,
  ) => {
    if (!currentUser) return;
    await respondShiftSwapRequest(mode, id, action, currentUser, adminNote);
    await refreshData(mode);
    const msg =
      action === 'admin_approve'
        ? 'Schichttausch freigegeben & Schichten getauscht.'
        : action === 'colleague_approve'
          ? 'Zustimmung gespeichert – wartet auf Admin-Freigabe.'
          : action === 'cancel'
            ? 'Tausch-Anfrage storniert.'
            : 'Schichttausch abgelehnt.';
    showToast(msg);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F6F9] text-sm text-slate-600">
        Team-Kalender wird geladen…
      </div>
    );
  }

  if (!currentUser || !settings) {
    return (
      <LoginView
        mode={mode}
        onLogin={handleLogin}
        onQuickDemoLogin={handleQuickDemoLogin}
      />
    );
  }

  const pendingCount = absences.filter((a) => a.status === 'pending').length;
  const openSwapCount = shifts.swapRequests.filter((s) => {
    const isOpen = s.status === 'pending_colleague' || s.status === 'colleague_approved';
    if (!isOpen) return false;
    if (currentUser.role === 'admin') return true;
    return s.targetEmployeeId === currentUser.id && s.status === 'pending_colleague';
  }).length;

  const isDashboardActive = activeTab === 'dashboard' && dashboardSectionTab === 'requests';
  const isHistoryActive = activeTab === 'dashboard' && dashboardSectionTab === 'history';
  const isCalendarActive = activeTab === 'calendar';
  const isShiftsActive = activeTab === 'shifts';
  const isAdminActive = activeTab === 'admin';

  const breadcrumbLabel = isCalendarActive
    ? 'Urlaubsplaner'
    : isShiftsActive
      ? 'Schichtplan'
      : isAdminActive
        ? 'Admin'
        : isHistoryActive
          ? 'Historie'
          : 'Übersicht';

  const navItemClass = (active: boolean) =>
    `w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium transition cursor-pointer border-l-4 ${
      active
        ? 'border-[#FBBA00] bg-white/12 text-white'
        : 'border-transparent text-blue-100/80 hover:bg-white/8 hover:text-white'
    }`;

  const renderSidebarContent = (showCloseButton = false) => (
    <div className="flex flex-col h-full bg-[#003B7A] text-white">
      {/* Logo & Branch Location */}
      <div className="px-4 pt-5 pb-4 border-b border-white/10">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <DachserLogo fullWidth />
          </div>
          {showCloseButton && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Menü schließen"
              className="p-1.5 rounded-lg text-blue-100 hover:bg-white/10 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="mt-3.5 inline-flex w-full items-center gap-1.5 rounded-lg bg-white/10 border border-white/10 px-2.5 py-1.5 text-[11px] font-medium text-blue-50">
          <MapPin className="w-3.5 h-3.5 text-[#FBBA00] shrink-0" />
          <span className="truncate">Niederlassung Koblenz · {settings.defaultState}</span>
        </div>
        <div className="mt-1.5 px-1 text-[11px] text-blue-200/75 truncate">
          {settings.teamName} · {teams.length} {teams.length === 1 ? 'Team' : 'Teams'}
        </div>
      </div>

      {/* Vertical Navigation */}
      <nav className="flex-1 py-4 space-y-1" aria-label="Hauptnavigation">
        <button
          type="button"
          onClick={() => handleNavigate('dashboard', 'requests')}
          className={navItemClass(isDashboardActive)}
        >
          <LayoutDashboard className={`w-4 h-4 shrink-0 ${isDashboardActive ? 'text-[#FBBA00]' : ''}`} />
          <span className="flex-1 text-left">Übersicht</span>
          {currentUser.role === 'admin' && pendingCount + openSwapCount > 0 && (
            <span
              className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#FBBA00] text-[#003B7A] text-[11px] font-bold"
              title={`${pendingCount} Abwesenheits- und ${openSwapCount} Schichttausch-Freigaben offen`}
            >
              {pendingCount + openSwapCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleNavigate('calendar')}
          className={navItemClass(isCalendarActive)}
        >
          <Users className={`w-4 h-4 shrink-0 ${isCalendarActive ? 'text-[#FBBA00]' : ''}`} />
          <span className="flex-1 text-left">Urlaubsplaner</span>
        </button>

        <button
          type="button"
          onClick={() => handleNavigate('shifts')}
          className={navItemClass(isShiftsActive)}
        >
          <CalendarClock className={`w-4 h-4 shrink-0 ${isShiftsActive ? 'text-[#FBBA00]' : ''}`} />
          <span className="flex-1 text-left">Schichtplan</span>
          {openSwapCount > 0 && (
            <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#FBBA00] text-[#003B7A] text-[11px] font-bold">
              {openSwapCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleNavigate('dashboard', 'history')}
          className={navItemClass(isHistoryActive)}
        >
          <History className={`w-4 h-4 shrink-0 ${isHistoryActive ? 'text-[#FBBA00]' : ''}`} />
          <span className="flex-1 text-left">Historie</span>
        </button>

        {currentUser.role === 'admin' && (
          <button
            type="button"
            onClick={() => handleNavigate('admin')}
            className={navItemClass(isAdminActive)}
          >
            <Settings className={`w-4 h-4 shrink-0 ${isAdminActive ? 'text-[#FBBA00]' : ''}`} />
            <span className="flex-1 text-left">Admin</span>
          </button>
        )}
      </nav>

      {/* User Footer */}
      <div className="p-4 border-t border-white/10">
        <div className="flex items-center gap-2.5">
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 ring-2 ring-white/20"
            style={{ backgroundColor: currentUser.color || '#004B9B' }}
          >
            {getInitials(currentUser.name)}
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-xs font-semibold text-white truncate">{currentUser.name}</div>
            <div className="text-[11px] text-blue-200/75 truncate">
              {currentUser.role === 'admin' ? 'Administrator' : 'Mitarbeiter'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setPasswordModalOpen(true);
            }}
            title="Passwort ändern"
            aria-label="Passwort ändern"
            className="p-2 rounded-lg text-blue-200 hover:bg-white/10 hover:text-white transition cursor-pointer shrink-0"
          >
            <KeyRound className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            title="Abmelden"
            aria-label="Abmelden"
            className="p-2 rounded-lg text-blue-200 hover:bg-white/10 hover:text-white transition cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F6F9] text-[#222222]">
      {/* Desktop Sidebar (Variante B) */}
      <aside className="no-print hidden lg:flex lg:flex-col w-60 shrink-0 sticky top-0 h-screen z-30 shadow-sm">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileMenuOpen && (
        <ModalOverlay
          variant="drawer"
          onClose={() => setMobileMenuOpen(false)}
          ariaLabel="Hauptmenü"
          backdropClassName="no-print lg:hidden"
          panelClassName="relative z-10 w-64 max-w-[82vw] h-full shadow-xl"
        >
          {renderSidebarContent(true)}
        </ModalOverlay>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Demo Mode Banner */}
        {mode === 'demo' && (
          <div className="no-print bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-center text-xs text-amber-900 flex flex-wrap items-center justify-center gap-2">
            <Database className="w-3.5 h-3.5 text-amber-700" />
            <span>
              <strong>Demo-Modus:</strong> Noch keine Neon-
              <code className="bg-amber-100 px-1 rounded">DATABASE_URL</code> verbunden. Änderungen
              bleiben lokal in deinem Browser gespeichert.
            </span>
          </div>
        )}

        {/* Mobile Compact Header */}
        <header className="no-print lg:hidden sticky top-0 z-30 bg-[#003B7A] text-white h-14 px-3 flex items-center justify-between gap-2 border-b-2 border-[#FBBA00]">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Menü öffnen"
              aria-expanded={mobileMenuOpen}
              className="p-2 rounded-lg text-white hover:bg-white/10 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <DachserLogo size="sm" />
            <span className="text-xs font-medium text-blue-100 truncate hidden sm:inline">
              Koblenz
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleOpenNewModal()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#FBBA00] text-[#003B7A] text-xs font-bold hover:bg-[#E5A900] transition cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="sm:hidden">Antrag</span>
            <span className="hidden sm:inline">Abwesenheit eintragen</span>
          </button>
        </header>

        {/* Desktop Context Top Bar */}
        <header className="no-print hidden lg:flex sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-[#DDE3EC] h-16 px-6 items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0 text-sm">
            <span className="text-slate-500">Team-Kalender</span>
            <span className="text-slate-300">/</span>
            <span className="font-bold text-[#003B7A]">{breadcrumbLabel}</span>
            <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-[#F4F6F9] border border-[#DDE3EC] px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
              <MapPin className="w-3 h-3 text-[#004B9B]" />
              Niederlassung Koblenz
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleOpenNewModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FBBA00] text-[#003B7A] text-xs font-bold shadow-xs hover:bg-[#E5A900] transition cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            Abwesenheit eintragen
          </button>
        </header>

        {/* Main Content */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
          {currentUser.mustChangePassword && (
            <div className="no-print mb-5 rounded-xl bg-amber-50 border border-amber-200 border-l-4 border-l-[#FBBA00] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-950">
                <KeyRound className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  <strong>Passwortwechsel empfohlen:</strong> Dein Passwort wurde zurückgesetzt –
                  bitte vergib jetzt ein eigenes Passwort.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-[#004B9B] text-white text-xs font-semibold hover:bg-[#003B7A] transition cursor-pointer shrink-0"
              >
                Passwort jetzt ändern
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              currentUser={currentUser}
              teams={teams}
              employees={employees}
              absences={absences}
              auditLogs={auditLogs}
              settings={settings}
              shifts={shifts}
              sectionTab={dashboardSectionTab}
              onSectionTabChange={setDashboardSectionTab}
              onOpenShiftPlan={() => handleNavigate('shifts')}
              onOpenAbsenceDetail={handleOpenAbsenceDetail}
              onDecideAbsence={handleDecideAbsence}
              onRespondShiftSwap={handleRespondShiftSwap}
            />
          )}

          {activeTab === 'calendar' && (
            <TeamCalendarView
              mode={mode}
              currentUserId={currentUser.id}
              teams={teams}
              employees={employees}
              absences={absences}
              settings={settings}
              shifts={shifts}
              onOpenNewModal={handleOpenNewModal}
              onSelectAbsence={(absence) => handleOpenAbsenceDetail(absence, false)}
            />
          )}

          {activeTab === 'shifts' && (
            <ShiftPlanView
              mode={mode}
              employees={employees}
              teams={teams}
              absences={absences}
              settings={settings}
              shifts={shifts}
              currentUser={currentUser}
              openSwapCount={openSwapCount}
              onSaveAssignment={handleSaveShiftAssignment}
              onDeleteAssignment={handleDeleteShiftAssignment}
              onApplyRotation={handleApplyShiftRotation}
              onOpenRotationModal={() => setRotationModalOpen(true)}
              onOpenSwapModal={(prefillDate) => setSwapModalState({ open: true, prefillDate })}
            />
          )}

          {activeTab === 'admin' && currentUser.role === 'admin' && (
            <AdminView
              mode={mode}
              mailStatus={mailStatus}
              teams={teams}
              employees={employees}
              absences={absences}
              settings={settings}
              shiftTemplates={shifts.templates}
              onSaveTeam={handleSaveTeam}
              onDeleteTeam={handleDeleteTeam}
              onSaveEmployee={handleSaveEmployee}
              onResetEmployeePassword={handleAdminResetPassword}
              onApplyCarryover={handleApplyCarryover}
              onSendTestEmail={handleSendTestEmail}
              onSaveSettings={handleSaveSettings}
              onSaveShiftTemplate={handleSaveShiftTemplate}
              onDeleteShiftTemplate={handleDeleteShiftTemplate}
              onResetDemo={handleResetDemo}
            />
          )}
        </main>
      </div>

      {/* Absence Modal */}
      {modalOpen && (
        <AbsenceModal
          currentUser={currentUser}
          teams={teams}
          employees={employees}
          absences={absences}
          settings={settings}
          prefillDate={modalPrefillDate}
          onClose={() => setModalOpen(false)}
          onSubmit={handleCreateAbsence}
        />
      )}

      {/* Password Change Modal */}
      {passwordModalOpen && (
        <PasswordModal
          mode={mode}
          currentUser={currentUser}
          onClose={() => setPasswordModalOpen(false)}
          onChangePassword={handleChangeOwnPassword}
        />
      )}

      {/* Shift Rotation & Backoffice Groups Modal */}
      {rotationModalOpen && currentUser.role === 'admin' && (
        <ShiftRotationModal
          employees={employees}
          templates={shifts.templates}
          groups={shifts.groups}
          rotations={shifts.rotations}
          onClose={() => setRotationModalOpen(false)}
          onSaveGroup={handleSaveShiftGroup}
          onDeleteGroup={handleDeleteShiftGroup}
          onSaveRotation={handleSaveShiftRotation}
        />
      )}

      {/* Shift Swap Modal */}
      {swapModalState.open && (
        <ShiftSwapModal
          employees={employees}
          templates={shifts.templates}
          assignments={shifts.assignments}
          swapRequests={shifts.swapRequests}
          currentUser={currentUser}
          prefillDate={swapModalState.prefillDate}
          onClose={() => setSwapModalState({ open: false })}
          onCreateSwap={handleCreateShiftSwap}
          onRespondSwap={handleRespondShiftSwap}
        />
      )}

      {/* Absence Detail / Edit Modal */}
      {selectedAbsenceModal && (() => {
        const selectedAbsence = absences.find((a) => a.id === selectedAbsenceModal.absenceId);
        if (!selectedAbsence) return null;
        return (
          <AbsenceDetailModal
            absence={selectedAbsence}
            currentUser={currentUser}
            teams={teams}
            employees={employees}
            absences={absences}
            settings={settings}
            initialEditMode={selectedAbsenceModal.startInEdit}
            onClose={() => setSelectedAbsenceModal(null)}
            onUpdate={handleUpdateAbsence}
            onDecide={handleDecideAbsence}
          />
        );
      })()}

      {/* Permanently mounted live region announces toast text without button labels */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {toast ? toast.message : ''}
      </div>

      {/* Toast Region */}
      <div
        role="region"
        aria-label="Benachrichtigungen"
        className="no-print fixed bottom-4 right-4 left-4 sm:left-auto z-[70] pointer-events-none flex justify-end"
      >
        {toast && (
          <div
            key={toast.id}
            onMouseEnter={clearToastTimer}
            onMouseLeave={() => scheduleToastDismiss(toast.id)}
            onFocus={clearToastTimer}
            onBlur={() => scheduleToastDismiss(toast.id)}
            className="ui-toast pointer-events-auto max-w-md w-full sm:w-auto flex items-center gap-3 rounded-xl bg-[#003B7A] border-l-4 border-[#FBBA00] text-white text-sm font-medium pl-4 pr-2.5 py-2.5 shadow-lg"
          >
            <span className="flex-1">{toast.message}</span>
            <button
              type="button"
              onClick={dismissToast}
              aria-label="Meldung schließen"
              className="p-1 rounded-lg text-blue-100 hover:bg-white/15 hover:text-white transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
