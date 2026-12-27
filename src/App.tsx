import { useCallback, useEffect, useState } from 'react';
import {
  CalendarDays,
  Database,
  LayoutDashboard,
  LogOut,
  Plus,
  Settings,
  Users,
} from 'lucide-react';
import type { Absence, AuditLogEntry, Employee, Team, TeamSettings } from '../shared/types';
import {
  createAbsence,
  deleteTeam,
  detectBackendHealth,
  fetchSessionUser,
  loadAppData,
  loginUser,
  logoutUser,
  quickDemoLogin,
  resetDemoStore,
  saveTeamSettings,
  updateAbsence,
  updateAbsenceStatus,
  upsertEmployee,
  upsertTeam,
  type AppMode,
  type CreateAbsenceInput,
  type UpdateAbsenceInput,
  type UpsertEmployeeInput,
  type UpsertTeamInput,
} from './lib/apiClient';
import { AbsenceDetailModal } from './components/AbsenceDetailModal';
import { AbsenceModal } from './components/AbsenceModal';
import { AdminView } from './components/AdminView';
import { DashboardView } from './components/DashboardView';
import { LoginView } from './components/LoginView';
import { TeamCalendarView } from './components/TeamCalendarView';

type Tab = 'dashboard' | 'calendar' | 'admin';

export default function App() {
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<AppMode>('demo');
  const [currentUser, setCurrentUser] = useState<Employee | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [absences, setAbsences] = useState<Absence[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [settings, setSettings] = useState<TeamSettings | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [modalOpen, setModalOpen] = useState(false);
  const [modalPrefillDate, setModalPrefillDate] = useState<string | undefined>(undefined);
  const [selectedAbsenceModal, setSelectedAbsenceModal] = useState<{
    absenceId: string;
    startInEdit: boolean;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const refreshData = useCallback(async (targetMode: AppMode) => {
    const data = await loadAppData(targetMode);
    setTeams(data.teams);
    setEmployees(data.employees);
    setAbsences(data.absences);
    setAuditLogs(data.auditLogs);
    setSettings(data.settings);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const health = await detectBackendHealth();
        if (!active) return;
        setMode(health.mode);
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
  };

  const handleQuickDemoLogin = async (employeeId: string) => {
    const user = await quickDemoLogin(employeeId);
    setCurrentUser(user);
    await refreshData('demo');
    setActiveTab('dashboard');
  };

  const handleLogout = async () => {
    await logoutUser(mode);
    setCurrentUser(null);
    setSelectedAbsenceModal(null);
    setActiveTab('dashboard');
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
    const updatedUser =
      fresh.employees.find((e) => e.id === currentUser?.id) ?? fresh.employees[0];
    setCurrentUser(updatedUser);
    showToast('Demo-Daten wurden zurückgesetzt.');
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Urlaubsplanner wird geladen…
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

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Demo Mode Banner */}
      {mode === 'demo' && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-center text-xs text-amber-900 flex flex-wrap items-center justify-center gap-2">
          <Database className="w-3.5 h-3.5 text-amber-700" />
          <span>
            <strong>Demo-Modus:</strong> Noch keine Neon-<code className="bg-amber-100 px-1 rounded">DATABASE_URL</code> verbunden.
            Änderungen bleiben lokal in deinem Browser gespeichert.
          </span>
        </div>
      )}

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div className="min-w-0 hidden sm:block">
              <div className="font-bold text-slate-900 text-sm leading-tight truncate">
                {settings.teamName}
              </div>
              <div className="text-[11px] text-slate-500 leading-tight">
                Urlaubsplanner · {settings.defaultState} · {teams.length} {teams.length === 1 ? 'Team' : 'Teams'}
              </div>
            </div>
          </div>

          <nav className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeTab === 'dashboard'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Übersicht</span>
              {currentUser.role === 'admin' && pendingCount > 0 && (
                <span className="ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold">
                  {pendingCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeTab === 'calendar'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Team-Kalender</span>
            </button>

            {currentUser.role === 'admin' && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  activeTab === 'admin'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Admin</span>
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleOpenNewModal()}
              className="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Antrag
            </button>

            <div className="hidden lg:flex flex-col items-end leading-tight pl-2">
              <span className="text-xs font-semibold text-slate-900">{currentUser.name}</span>
              <span className="text-[10px] text-slate-500">
                {currentUser.role === 'admin' ? 'Administrator' : 'Mitarbeiter'}
              </span>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              title="Abmelden"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'dashboard' && (
          <DashboardView
            currentUser={currentUser}
            teams={teams}
            employees={employees}
            absences={absences}
            auditLogs={auditLogs}
            settings={settings}
            onOpenNewModal={() => handleOpenNewModal()}
            onOpenAbsenceDetail={handleOpenAbsenceDetail}
            onDecideAbsence={handleDecideAbsence}
          />
        )}

        {activeTab === 'calendar' && (
          <TeamCalendarView
            currentUserId={currentUser.id}
            teams={teams}
            employees={employees}
            absences={absences}
            settings={settings}
            onOpenNewModal={handleOpenNewModal}
            onSelectAbsence={(absence) => handleOpenAbsenceDetail(absence, false)}
          />
        )}

        {activeTab === 'admin' && currentUser.role === 'admin' && (
          <AdminView
            mode={mode}
            teams={teams}
            employees={employees}
            absences={absences}
            settings={settings}
            onSaveTeam={handleSaveTeam}
            onDeleteTeam={handleDeleteTeam}
            onSaveEmployee={handleSaveEmployee}
            onSaveSettings={handleSaveSettings}
            onResetDemo={handleResetDemo}
          />
        )}
      </main>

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

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 text-white text-sm font-medium px-4 py-3 shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
