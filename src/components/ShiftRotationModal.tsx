import { useMemo, useState } from 'react';
import { Plus, Repeat, ShieldCheck, Trash2, Users, X } from 'lucide-react';
import { ModalOverlay } from './ModalOverlay';
import {
  DEFAULT_STANDARD_ROTATION_IDS,
  getIsoWeekMonday,
  partitionEmployeesForShiftPlan,
  sortShiftTemplatesForMatrix,
} from '../../shared/shifts';
import type {
  Employee,
  ShiftGroup,
  ShiftGroupMode,
  ShiftRotation,
  ShiftTemplate,
} from '../../shared/types';
import { getTodayIsoLocal } from '../lib/format';

interface ShiftRotationModalProps {
  employees: Employee[];
  templates: ShiftTemplate[];
  groups: ShiftGroup[];
  rotations: ShiftRotation[];
  onClose: () => void;
  onSaveGroup: (input: {
    id?: string;
    name: string;
    mode: ShiftGroupMode;
    primaryTemplateId: string;
    secondaryTemplateId: string | null;
    anchorWeekStart: string;
    memberEmployeeIds: string[];
  }) => Promise<void>;
  onDeleteGroup: (id: string) => Promise<void>;
  onSaveRotation: (input: {
    employeeId: string;
    templateIds: string[];
    anchorWeekStart: string;
  }) => Promise<void>;
}

export function ShiftRotationModal({
  employees,
  templates,
  groups,
  rotations,
  onClose,
  onSaveGroup,
  onDeleteGroup,
  onSaveRotation,
}: ShiftRotationModalProps) {
  const [tab, setTab] = useState<'groups' | 'rotations'>('groups');
  const defaultAnchor = getIsoWeekMonday(getTodayIsoLocal());

  const activeEmployees = useMemo(() => employees.filter((e) => e.isActive), [employees]);
  const orderedTemplates = useMemo(() => sortShiftTemplatesForMatrix(templates), [templates]);
  const backofficeTemplates = useMemo(
    () => orderedTemplates.filter((t) => t.isBackoffice),
    [orderedTemplates],
  );
  const standardTemplates = useMemo(
    () => orderedTemplates.filter((t) => !t.isBackoffice),
    [orderedTemplates],
  );

  const { standardEmployees } = useMemo(
    () => partitionEmployeesForShiftPlan(activeEmployees, groups),
    [activeEmployees, groups],
  );

  // Backoffice Group Form State
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupName, setGroupName] = useState<string>('');
  const [groupMode, setGroupMode] = useState<ShiftGroupMode>('rotating');
  const [primaryTemplateId, setPrimaryTemplateId] = useState<string>(
    backofficeTemplates[0]?.id ?? orderedTemplates[0]?.id ?? '',
  );
  const [secondaryTemplateId, setSecondaryTemplateId] = useState<string>(
    backofficeTemplates[1]?.id ?? backofficeTemplates[0]?.id ?? '',
  );
  const [groupAnchor, setGroupAnchor] = useState<string>(defaultAnchor);
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetGroupForm = () => {
    setEditingGroupId(null);
    setGroupName('');
    setGroupMode('rotating');
    setPrimaryTemplateId(backofficeTemplates[0]?.id ?? orderedTemplates[0]?.id ?? '');
    setSecondaryTemplateId(backofficeTemplates[1]?.id ?? backofficeTemplates[0]?.id ?? '');
    setGroupAnchor(defaultAnchor);
    setGroupMembers([]);
    setError(null);
  };

  const startEditGroup = (grp: ShiftGroup) => {
    setEditingGroupId(grp.id);
    setGroupName(grp.name);
    setGroupMode(grp.mode);
    setPrimaryTemplateId(grp.primaryTemplateId);
    setSecondaryTemplateId(grp.secondaryTemplateId ?? backofficeTemplates[1]?.id ?? '');
    setGroupAnchor(grp.anchorWeekStart);
    setGroupMembers([...grp.memberEmployeeIds]);
    setError(null);
  };

  const toggleGroupMember = (empId: string) => {
    setGroupMembers((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId],
    );
  };

  const handleGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!groupName.trim()) {
      setError('Bitte einen Namen für die Backoffice-Gruppe angeben.');
      return;
    }
    setSaving(true);
    try {
      await onSaveGroup({
        id: editingGroupId ?? undefined,
        name: groupName.trim(),
        mode: groupMode,
        primaryTemplateId,
        secondaryTemplateId: groupMode === 'rotating' ? secondaryTemplateId || null : null,
        anchorWeekStart: groupAnchor,
        memberEmployeeIds: groupMembers,
      });
      resetGroupForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fehler beim Speichern der Gruppe.');
    } finally {
      setSaving(false);
    }
  };

  // Helper to build rotated F -> FF -> S -> M sequence starting at a given shift ID
  const buildStandardCycleStartingAt = (startId: string): string[] => {
    const base =
      standardTemplates.length > 0
        ? standardTemplates.map((t) => t.id)
        : [...DEFAULT_STANDARD_ROTATION_IDS];
    const idx = base.indexOf(startId);
    if (idx <= 0) return base;
    return [...base.slice(idx), ...base.slice(0, idx)];
  };

  const handleSetStandardStartShift = async (employeeId: string, startTemplateId: string) => {
    setSaving(true);
    setError(null);
    try {
      const existing = rotations.find((r) => r.employeeId === employeeId);
      await onSaveRotation({
        employeeId,
        templateIds: buildStandardCycleStartingAt(startTemplateId),
        anchorWeekStart: existing?.anchorWeekStart ?? defaultAnchor,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fehler beim Speichern der Rotation.');
    } finally {
      setSaving(false);
    }
  };

  const handleSetStandardAnchor = async (employeeId: string, anchorDate: string) => {
    setSaving(true);
    setError(null);
    try {
      const existing = rotations.find((r) => r.employeeId === employeeId);
      const seq =
        existing && existing.templateIds.length > 0
          ? existing.templateIds
          : standardTemplates.map((t) => t.id);
      await onSaveRotation({
        employeeId,
        templateIds: seq,
        anchorWeekStart: getIsoWeekMonday(anchorDate),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fehler beim Speichern der Anker-Woche.');
    } finally {
      setSaving(false);
    }
  };

  const templateMap = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);

  return (
    <ModalOverlay
      onClose={onClose}
      labelledBy="shift-rotation-modal-title"
      panelClassName="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-[#DDE3EC] bg-white shadow-xl"
    >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DDE3EC] px-5 py-4">
          <div>
            <h3 id="shift-rotation-modal-title" className="text-base font-bold text-[#003B7A]">
              Backoffice-Gruppen & Standard-Rotation
            </h3>
            <p className="text-xs text-slate-500">
              Backoffice (BO1/BO2) wird oben fixiert · Standard-Schichten rotieren automatisch F → FF → S → M
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-[#DDE3EC] bg-slate-50 px-5 py-2.5">
          <button
            type="button"
            onClick={() => setTab('groups')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'groups'
                ? 'bg-[#003B7A] text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Backoffice-Gruppen ({groups.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('rotations')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'rotations'
                ? 'bg-[#003B7A] text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
            Standard-Rotation ({standardEmployees.length} MA)
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {error}
            </div>
          )}

          {tab === 'groups' ? (
            <div className="space-y-5">
              {/* Existing Groups */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-bold tracking-wide text-slate-500 uppercase">
                  Aktive Backoffice-Gruppen (oben im Schichtplan fixiert)
                </h4>
                {groups.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#DDE3EC] p-4 text-xs text-slate-500">
                    Noch keine Backoffice-Gruppe angelegt. Lege unten eine Gruppe für BO1/BO2 an.
                  </p>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {groups.map((grp) => {
                      const pTpl = templateMap.get(grp.primaryTemplateId);
                      const sTpl = grp.secondaryTemplateId
                        ? templateMap.get(grp.secondaryTemplateId)
                        : null;
                      const members = activeEmployees.filter((e) =>
                        grp.memberEmployeeIds.includes(e.id),
                      );
                      return (
                        <div
                          key={grp.id}
                          className="rounded-xl border border-[#DDE3EC] bg-slate-50/70 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-bold text-[#003B7A]">{grp.name}</div>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                                {pTpl && (
                                  <span
                                    className="rounded px-1.5 py-0.5 font-bold text-white"
                                    style={{ backgroundColor: pTpl.color }}
                                  >
                                    {pTpl.shortCode}
                                  </span>
                                )}
                                {grp.mode === 'rotating' && sTpl ? (
                                  <>
                                    <span>↔</span>
                                    <span
                                      className="rounded px-1.5 py-0.5 font-bold text-white"
                                      style={{ backgroundColor: sTpl.color }}
                                    >
                                      {sTpl.shortCode}
                                    </span>
                                    <span className="text-slate-500">(wöchentl. Wechsel)</span>
                                  </>
                                ) : (
                                  <span className="text-slate-500">(fest)</span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEditGroup(grp)}
                                className="rounded-lg border border-[#DDE3EC] bg-white px-2 py-1 text-[11px] font-semibold text-[#003B7A] hover:bg-slate-50"
                              >
                                Bearbeiten
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteGroup(grp.id)}
                                className="rounded-lg p-1 text-rose-500 hover:bg-rose-50"
                                title="Gruppe löschen"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {members.length === 0 ? (
                              <span className="text-[11px] text-slate-400">Keine Mitarbeiter zugewiesen</span>
                            ) : (
                              members.map((m) => (
                                <span
                                  key={m.id}
                                  className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-[#DDE3EC]"
                                >
                                  <Users className="h-3 w-3 text-teal-600" />
                                  {m.name}
                                </span>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Group Editor Form */}
              <form
                onSubmit={handleGroupSubmit}
                className="space-y-3.5 rounded-2xl border border-[#DDE3EC] bg-white p-4"
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-[#003B7A] uppercase">
                    {editingGroupId ? 'Backoffice-Gruppe bearbeiten' : 'Neue Backoffice-Gruppe anlegen'}
                  </h4>
                  {editingGroupId && (
                    <button
                      type="button"
                      onClick={resetGroupForm}
                      className="text-xs font-medium text-slate-500 hover:text-slate-800"
                    >
                      Neu anlegen
                    </button>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Gruppenname
                    </label>
                    <input
                      type="text"
                      required
                      value={groupName}
                      onChange={(e) => setGroupName(e.target.value)}
                      placeholder="z. B. Backoffice 1 (BO1 ↔ BO2)"
                      className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Modus</label>
                    <select
                      value={groupMode}
                      onChange={(e) => setGroupMode(e.target.value as ShiftGroupMode)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                    >
                      <option value="rotating">Wöchentlicher Wechsel (BO1 ↔ BO2)</option>
                      <option value="fixed">Fest (immer gleiche Backoffice-Schicht)</option>
                    </select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {groupMode === 'rotating' ? 'Start-Schicht (Anker-KW)' : 'Feste Schicht'}
                    </label>
                    <select
                      value={primaryTemplateId}
                      onChange={(e) => setPrimaryTemplateId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                    >
                      {(backofficeTemplates.length > 0 ? backofficeTemplates : orderedTemplates).map(
                        (t) => (
                          <option key={t.id} value={t.id}>
                            {t.shortCode} – {t.name} ({t.startTime}–{t.endTime})
                          </option>
                        ),
                      )}
                    </select>
                  </div>

                  {groupMode === 'rotating' && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Wechsel-Schicht (Folge-KW)
                      </label>
                      <select
                        value={secondaryTemplateId}
                        onChange={(e) => setSecondaryTemplateId(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                      >
                        {(backofficeTemplates.length > 0 ? backofficeTemplates : orderedTemplates).map(
                          (t) => (
                            <option key={t.id} value={t.id}>
                              {t.shortCode} – {t.name} ({t.startTime}–{t.endTime})
                            </option>
                          ),
                        )}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Anker-Woche (Montag)
                    </label>
                    <input
                      type="date"
                      value={groupAnchor}
                      onChange={(e) => setGroupAnchor(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Zugeordnete Backoffice-Mitarbeiter (werden oben im Schichtplan fixiert)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {activeEmployees.map((emp) => {
                      const checked = groupMembers.includes(emp.id);
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          onClick={() => toggleGroupMember(emp.id)}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                            checked
                              ? 'border-teal-600 bg-teal-50 text-teal-900'
                              : 'border-[#DDE3EC] bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {checked ? '✓ ' : ''}
                          {emp.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#004B9B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#003B7A] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {editingGroupId ? 'Gruppe aktualisieren' : 'Gruppe speichern'}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            /* Tab 2: Standard Employee Rotations (F -> FF -> S -> M) */
            <div className="space-y-3">
              <p className="rounded-xl border border-[#DDE3EC] bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                Wähle pro Standard-Mitarbeiter die <strong>Start-Schicht in der Anker-Woche</strong>.
                Danach rotiert die Schicht automatisch wöchentlich weiter im festen Muster{' '}
                <strong className="text-[#003B7A]">F → FF → S → M</strong>. Backoffice-Mitarbeiter
                werden getrennt über den Tab <em>Backoffice-Gruppen</em> gesteuert.
              </p>

              <div className="divide-y divide-[#DDE3EC] rounded-2xl border border-[#DDE3EC]">
                {standardEmployees.map((emp) => {
                  const rot = rotations.find((r) => r.employeeId === emp.id);
                  const currentStartId = rot?.templateIds[0] ?? '';
                  const anchor = rot?.anchorWeekStart ?? defaultAnchor;

                  return (
                    <div
                      key={emp.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-[160px]">
                        <div className="text-sm font-semibold text-slate-900">{emp.name}</div>
                        <div className="text-[11px] text-slate-500">{emp.department}</div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {standardTemplates.map((tpl) => {
                          const isStart = currentStartId === tpl.id;
                          return (
                            <button
                              key={tpl.id}
                              type="button"
                              disabled={saving}
                              onClick={() => handleSetStandardStartShift(emp.id, tpl.id)}
                              className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                                isStart
                                  ? 'text-white shadow-xs ring-2 ring-[#003B7A]/30'
                                  : 'border border-[#DDE3EC] bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                              style={isStart ? { backgroundColor: tpl.color } : undefined}
                              title={`Startet in Anker-KW mit ${tpl.name} (${tpl.startTime}–${tpl.endTime})`}
                            >
                              {tpl.shortCode}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-400">Anker-KW:</span>
                        <input
                          type="date"
                          value={anchor}
                          onChange={(e) => handleSetStandardAnchor(emp.id, e.target.value)}
                          className="rounded-lg border border-[#DDE3EC] px-2 py-1 text-xs text-slate-700"
                        />
                      </div>
                    </div>
                  );
                })}
                {standardEmployees.length === 0 && (
                  <div className="p-4 text-center text-xs text-slate-500">
                    Alle aktiven Mitarbeiter sind aktuell Backoffice-Gruppen zugeordnet.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-[#DDE3EC] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#003B7A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#004B9B]"
          >
            Fertig
          </button>
        </div>
    </ModalOverlay>
  );
}
