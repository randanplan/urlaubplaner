import { useMemo, useState } from 'react';
import { Clock, Plus, Trash2 } from 'lucide-react';
import {
  calculateNetShiftMinutes,
  formatNetHours,
  sortShiftTemplatesForMatrix,
} from '../../shared/shifts';
import type { ShiftTemplate } from '../../shared/types';

interface ShiftTemplatesAdminSectionProps {
  templates: ShiftTemplate[];
  onSaveTemplate: (input: Omit<ShiftTemplate, 'id'> & { id?: string }) => Promise<void>;
  onDeleteTemplate: (id: string) => Promise<void>;
}

const PRESET_TERTIARY_COLORS = [
  { hex: '#0D9488', label: 'Blaugrün / Petrol' },
  { hex: '#4F46E5', label: 'Blauviolett / Indigo' },
  { hex: '#65A30D', label: 'Gelbgrün / Limette' },
  { hex: '#1D4ED8', label: 'Kobaltblau' },
  { hex: '#EA580C', label: 'Rotorange' },
  { hex: '#D97706', label: 'Gelborange / Ocker' },
  { hex: '#A21CAF', label: 'Rotviolett / Purpur' },
];

export function ShiftTemplatesAdminSection({
  templates,
  onSaveTemplate,
  onDeleteTemplate,
}: ShiftTemplatesAdminSectionProps) {
  const ordered = useMemo(() => sortShiftTemplatesForMatrix(templates), [templates]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [shortCode, setShortCode] = useState('');
  const [startTime, setStartTime] = useState('07:00');
  const [endTime, setEndTime] = useState('15:30');
  const [breakMinutes, setBreakMinutes] = useState(30);
  const [color, setColor] = useState('#1D4ED8');
  const [isBackoffice, setIsBackoffice] = useState(false);
  const [sortOrder, setSortOrder] = useState(10);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setShortCode('');
    setStartTime('07:00');
    setEndTime('15:30');
    setBreakMinutes(30);
    setColor('#1D4ED8');
    setIsBackoffice(false);
    setSortOrder(ordered.length + 1);
    setError(null);
  };

  const startEdit = (tpl: ShiftTemplate) => {
    setEditingId(tpl.id);
    setName(tpl.name);
    setShortCode(tpl.shortCode);
    setStartTime(tpl.startTime);
    setEndTime(tpl.endTime);
    setBreakMinutes(tpl.breakMinutes);
    setColor(tpl.color);
    setIsBackoffice(tpl.isBackoffice);
    setSortOrder(tpl.sortOrder);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await onSaveTemplate({
        id: editingId ?? undefined,
        name: name.trim(),
        shortCode: shortCode.trim().toUpperCase(),
        startTime,
        endTime,
        breakMinutes,
        color,
        isBackoffice,
        sortOrder,
        isActive: true,
      });
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fehler beim Speichern des Schichttyps.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-[#DDE3EC] bg-white p-5 shadow-xs">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EBF2FA] text-[#004B9B]">
            <Clock className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#003B7A]">Schichttypen verwalten</h2>
            <p className="text-xs text-slate-500">
              Standard-Schichten (BO1, BO2, F, FF, S, M) anpassen oder weitere Schichttypen ergänzen
            </p>
          </div>
        </div>
      </div>

      {/* Existing Shift Templates */}
      <div className="mb-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {ordered.map((tpl) => {
          const net = formatNetHours(
            calculateNetShiftMinutes(tpl.startTime, tpl.endTime, tpl.breakMinutes),
          );
          return (
            <div
              key={tpl.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-[#DDE3EC] bg-slate-50/70 p-3"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="flex h-9 w-11 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
                  style={{ backgroundColor: tpl.color }}
                >
                  {tpl.shortCode}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-bold text-slate-900">{tpl.name}</span>
                    {tpl.isBackoffice && (
                      <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[9px] font-bold text-teal-800">
                        BO
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {tpl.startTime}–{tpl.endTime} · {tpl.breakMinutes}m · {net}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => startEdit(tpl)}
                  className="rounded-lg border border-[#DDE3EC] bg-white px-2 py-1 text-[11px] font-semibold text-[#003B7A] hover:bg-slate-50"
                >
                  Bearbeiten
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTemplate(tpl.id)}
                  className="rounded-lg p-1 text-rose-500 hover:bg-rose-50"
                  title="Schichttyp löschen"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add / Edit Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-xl border border-[#DDE3EC] bg-slate-50/40 p-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-[#003B7A] uppercase">
            {editingId ? 'Schichttyp bearbeiten' : 'Neuen Schichttyp anlegen'}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              Abbrechen
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-6">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="z. B. Spät 2"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Kürzel</label>
            <input
              type="text"
              required
              maxLength={6}
              value={shortCode}
              onChange={(e) => setShortCode(e.target.value.toUpperCase())}
              placeholder="S2"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm uppercase"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Start</label>
            <input
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Ende</label>
            <input
              type="time"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Pause (Min.)</label>
            <input
              type="number"
              min={0}
              max={180}
              value={breakMinutes}
              onChange={(e) => setBreakMinutes(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-slate-700">Farbe:</span>
              {PRESET_TERTIARY_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => setColor(c.hex)}
                  title={c.label}
                  className={`h-6 w-6 rounded-full border-2 transition ${
                    color.toLowerCase() === c.hex.toLowerCase()
                      ? 'scale-110 border-[#003B7A]'
                      : 'border-white shadow-xs'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-6 w-8 cursor-pointer rounded border border-slate-300 bg-white"
              />
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isBackoffice}
                onChange={(e) => setIsBackoffice(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-[#004B9B]"
              />
              Backoffice-Schicht (oben fixiert)
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#004B9B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#003B7A] disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {editingId ? 'Änderungen speichern' : 'Schichttyp anlegen'}
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}
      </form>
    </section>
  );
}
