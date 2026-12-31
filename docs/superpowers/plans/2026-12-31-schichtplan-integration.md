# Phase 6 – Verzahnung des Schichtplans (v0.7.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Verzahnt das bestehende Schichtplan-Modul (`v0.6.0`) mit E-Mail-Benachrichtigungen bei Schichttausch (inkl. eigenem Admin-Schalter & Bugfix der Sperrprüfung), optional zuschaltbaren `Europe/Berlin`-Schichten im ICS-Kalenderabo, Excel-/CSV-Exporten (Matrix + HR-Einzelzeilen) sowie Dashboard-Direktfreigabe und Historie-Filter.

**Architecture:** Direkt-Erweiterung der bestehenden Module (`shared/shifts.ts`, `shared/mailTemplates.ts`, `shared/ics.ts`, `shared/csvExport.ts`, `api/settings.ts`, `api/shift-swaps.ts`, `api/calendar.ts`, `DashboardView.tsx`, `ShiftPlanView.tsx`, `CalendarExportModal.tsx`, `AdminView.tsx`) mit einem neuen server-internen Helper `api/_lib/recipients.ts` (zählt nicht als Route). Bestehende ICS-v1-Tokens bleiben für Abwesenheits-Feeds 100 % abwärtskompatibel; `includeShifts=1` erzwingt einen signierten v2-Token oder eine aktive Session.

**Tech Stack:** TypeScript (`strict`, ESM/`NodeNext` in `shared/` & `api/`), React 19, Vite 6, Tailwind CSS v4, Drizzle ORM + Neon Postgres, Vercel Serverless Functions, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-31-schichtplan-integration-design.md`

## Global Constraints

- **Vercel Hobby-Plan:** Maximal 12 Routen unter `api/`. Aktuell **9/12** → **0 neue Routendateien** unter `api/` (Helfer ausschließlich unter `api/_lib/`).
- **ESM (`NodeNext`):** Alle relativen Imports in `api/` und `shared/` müssen mit `.js` enden.
- **UTC-ISO-Datum (`YYYY-MM-DD`):** Keine lokale TZ-Drift bei Datumsarithmetik (`shared/holidays.ts`, `shared/shifts.ts`).
- **Demo-Modus-Parität:** `notifyShiftSwap`, Dashboard-Aktionen, CSV-Downloads, korrigierter Sperr-Check und `.ics`-Direktdownload müssen im Demo-Modus (`localStorage`) vollständig funktionieren inkl. Migration bestehender Stände.
- **Sprache:** UI, E-Mails, CSV/ICS-Texte und `STATUS.md` auf Deutsch; Code-Bezeichner auf Englisch.
- **Qualitäts-Gates (`verification-before-completion`):** `npm run typecheck`, `npm test`, `npm run build` (alle Exit-Code 0) mit frischem Output-Nachweis vor Abschlussbehauptungen.

## Review Focus

1. **Tagübergreifender Schichttausch (`requesterDate !== targetDate`) mit Abwesenheit am gekreuzten vs. eigenen Tag:** Ist Mitarbeiter A am `targetDate` (nicht `requesterDate`) krank/im Urlaub, muss der Tausch erlaubt bleiben, weil A an `requesterDate` bleibt; ist A an `requesterDate` blockiert, muss der Tausch sowohl bei Erstellung (`POST`) als auch bei Freigabe (`admin_approve`) abgelehnt werden → Test in Task 1.
2. **Alter ICS-v1-Token mit angehängtem `&includeShifts=1`:** Ein v1-Token (`ics:v1:${scope}:${targetId}`) muss bei `includeShifts=false` akzeptiert und bei `includeShifts=true` abgelehnt werden; ein v2-Token (`ics:v2:${scope}:${targetId}:shifts`) muss bei `includeShifts=true` akzeptiert werden → Test in Task 3.
3. **Nachtschicht / Über-Mitternacht-Zeitfenster (`endTime <= startTime`, z. B. `22:00–06:00`) im ICS-Export:** `DTEND;TZID=Europe/Berlin` muss auf `addOneDayIso(date)` springen, damit Outlook/Google/Apple keinen negativen Termin erhalten → Test in Task 3.
4. **CSV-Formel-Injektion in individuellen Schicht-Labels, Schicht-Notizen oder Gruppennamen (`=1+1`, `+cmd`, `-2`, `@SUM`):** Sowohl `buildShiftPlanMatrixCsv` als auch `buildShiftAssignmentsCsv` müssen führende Formelzeichen über `escapeCsvCell` entschärfen und UTF-8 BOM + `;` liefern → Test in Task 4.
5. **HTML-Escaping in Schichttausch-E-Mails & teamübergreifende Admin-Deduplizierung:** Alle 3 Mail-Templates müssen untrusted Strings (`<script>`, `&`, `"`) escapen, und `resolveSwapAdminEmails` muss bei Teams ohne lokalen Team-Admin sauber pro Team auf alle aktiven Admins zurückfallen ohne doppelte Empfängeradressen → Test in Task 2.

---

### Task 1: `notify_shift_swap`-Konfiguration & gemeinsame Schichttausch-Helfer (inkl. Sperrprüfung-Bugfix)

**Files:**
- Modify: `shared/types.ts:113-126` (`TeamSettings.notifyShiftSwap`)
- Modify: `shared/shifts.ts` (neue Helfer `formatShiftLabelForEmail`, `validateShiftSwapBlock`)
- Modify: `api/_lib/schema.ts:85-98` (`teamSettings.notifyShiftSwap`)
- Modify: `api/_lib/bootstrap.ts:85-115` (`CREATE TABLE` + `ALTER TABLE team_settings ADD COLUMN IF NOT EXISTS notify_shift_swap`)
- Modify: `api/_lib/seedData.ts:5-18` (`DEMO_SETTINGS.notifyShiftSwap`)
- Modify: `api/settings.ts:20-35,148-192` (`toSettings`, `PATCH` Persistenz & Audit-Diff)
- Modify: `src/lib/apiClient.ts` (`loadDemoStore` Migration, `saveTeamSettings` Diff)
- Modify: `src/components/AdminView.tsx` (4. Checkbox in „Aktive E-Mail-Auslöser“)
- Test: `tests/phase6.test.ts` (erstellen)

**Interfaces:**
- Produces in `shared/types.ts`: `TeamSettings.notifyShiftSwap?: boolean`
- Produces in `shared/shifts.ts`:
  - `formatShiftLabelForEmail(assignment: Pick<ShiftAssignment, 'templateId' | 'customLabel' | 'customStartTime' | 'customEndTime'>, templateMap: Map<string, ShiftTemplate>): string`
  - `validateShiftSwapBlock(params: { requesterId: string; requesterDate: string; targetEmployeeId: string; targetDate: string; absences: Absence[]; settings: Pick<TeamSettings, 'defaultState'> }): { blocked: boolean; reasonLabel?: string; blockedEmployeeId?: string; blockedDate?: string }`

- [ ] **Step 1: Write failing tests in `tests/phase6.test.ts`**

Create `tests/phase6.test.ts` testing:
1. `validateShiftSwapBlock` allows cross-date swap (`2027-01-11` vs `2027-01-14`) when A is sick on `2027-01-14` (opposite date) and free on `2027-01-11` (own date).
2. `validateShiftSwapBlock` blocks swap when A has approved vacation on `2027-01-11` (own `requesterDate`) OR B has approved sick leave on `2027-01-14` (own `targetDate`) OR either date is a DE-RP holiday (e.g. `2027-05-27` Fronleichnam).
3. `validateShiftSwapBlock` allows swap when A has approved Homeoffice (`remote`) on `requesterDate`.
4. `formatShiftLabelForEmail` returns `'Früh (F) · 07:00–15:30 Uhr'` for template `'shift-f'` and `'Teilzeit (IND) · 08:00–12:30 Uhr'` for custom slots.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/phase6.test.ts`
Expected: FAIL because `validateShiftSwapBlock` and `formatShiftLabelForEmail` are not exported from `shared/shifts.ts`.

- [ ] **Step 3: Implement helpers in `shared/shifts.ts` & add `notifyShiftSwap` across schema/bootstrap/settings/AdminView**

- In `shared/shifts.ts`:
  - Export `formatShiftLabelForEmail`: returns `${tpl.name} (${tpl.shortCode}) · ${tpl.startTime}–${tpl.endTime} Uhr` when template exists, otherwise `${assignment.customLabel?.trim() || 'Individuell'} (IND) · ${assignment.customStartTime ?? '??:??'}–${assignment.customEndTime ?? '??:??'} Uhr`.
  - Export `validateShiftSwapBlock`: evaluates `getShiftDayBlockInfo(requesterDate, requesterId, absences, settings)` and `getShiftDayBlockInfo(targetDate, targetEmployeeId, absences, settings)` (STRICTLY own dates, fixing the v0.6.0 inversion bug).
- In `shared/types.ts`, `api/_lib/schema.ts`, `api/_lib/bootstrap.ts`, `api/_lib/seedData.ts`, `api/settings.ts`, `src/lib/apiClient.ts`, `src/components/AdminView.tsx`:
  - Add `notifyShiftSwap` (`notify_shift_swap boolean NOT NULL DEFAULT true`), mirror `notifySubstitute` in `api/settings.ts` (including audit diff `Mail bei Schichttausch: Aktiv/Aus`), ensure `loadDemoStore` defaults missing `settings.notifyShiftSwap` to `true`, and add the 4th checkbox in `AdminView.tsx` (*„Schichttausch-Anfragen (an Kollege), Zustimmungen (an Admins) & Freigaben“*) included in `saveMailPrefs`.

- [ ] **Step 4: Run tests & typecheck**

Run: `npx vitest run tests/phase6.test.ts && npm run typecheck`
Expected: PASS (4/4 new tests, 0 TS errors).

- [ ] **Step 5: Commit**

```bash
git add shared/types.ts shared/shifts.ts api/_lib/schema.ts api/_lib/bootstrap.ts api/_lib/seedData.ts api/settings.ts src/lib/apiClient.ts src/components/AdminView.tsx tests/phase6.test.ts
git commit -m "feat(shifts): add notify_shift_swap setting and fix cross-date swap block check"
```

---

### Task 2: Schichttausch-E-Mail-Templates, Admin-Empfängerlogik & Versand-Trigger (`api/shift-swaps.ts` + Demo-Parität)

**Files:**
- Create: `api/_lib/recipients.ts`
- Modify: `shared/mailTemplates.ts` (3 neue Templates)
- Modify: `api/shift-swaps.ts` (Bugfix Sperrprüfung in `POST` + `admin_approve`, Versand-Trigger für `POST`, `colleague_approve`, `colleague_reject`, `admin_approve`, `admin_reject`)
- Modify: `src/lib/apiClient.ts` (`createShiftSwapRequest` & `respondShiftSwapRequest` nutzen `validateShiftSwapBlock`)
- Test: `tests/phase6.test.ts`

**Interfaces:**
- Consumes: `validateShiftSwapBlock`, `formatShiftLabelForEmail` from `shared/shifts.js`; `TeamSettings.notifyShiftSwap`; `sendNotificationEmail`, `getPublicAppUrl` from `api/_lib/mailer.js`.
- Produces in `shared/mailTemplates.ts`:
  - `buildShiftSwapColleagueRequestEmail(params: { requesterName: string; targetName: string; requesterDate: string; targetDate: string; requesterShiftLabel: string; targetShiftLabel: string; note?: string | null; appUrl: string }): RenderedEmail`
  - `buildShiftSwapAdminApprovalEmail(params: { requesterName: string; targetName: string; requesterDate: string; targetDate: string; requesterShiftLabel: string; targetShiftLabel: string; note?: string | null; appUrl: string }): RenderedEmail`
  - `buildShiftSwapDecisionEmail(params: { approved: boolean; decidedByName: string; decidedByRole: 'admin' | 'colleague'; requesterName: string; targetName: string; requesterDate: string; targetDate: string; requesterOldShift: string; requesterNewShift: string; targetOldShift: string; targetNewShift: string; colleagueHadApproved?: boolean; adminNote?: string | null; appUrl: string }): RenderedEmail`
- Produces in `api/_lib/recipients.ts`:
  - `resolveSwapAdminEmails(allEmployees: Pick<Employee, 'isActive' | 'role' | 'teamId' | 'email'>[], teamIds: Array<string | undefined>): string[]`

- [ ] **Step 1: Write failing tests in `tests/phase6.test.ts`**

Add tests covering:
1. `buildShiftSwapColleagueRequestEmail`: contains requester/target names, German formatted dates (`11.01.2027`), shift labels, escapes HTML (`<script>alert(1)</script>` not present raw in `html`).
2. `buildShiftSwapAdminApprovalEmail`: contains badge text `"Kollege zugestimmt"`, both names & shift labels, escapes HTML.
3. `buildShiftSwapDecisionEmail`:
   - For `approved: true`, clearly renders `<requesterDate>: <old> → <new>` and `<targetDate>: <old> → <new>` in both `html` and `text`, includes `adminNote` escaped.
   - For `approved: false, decidedByRole: 'colleague'`, states colleague rejected.
4. `resolveSwapAdminEmails`:
   - Same team with 1 team admin → returns only that admin.
   - Cross-team where Team A has a team admin and Team B has NO team admin → applies per-team fallback and returns deduplicated union of Team A admin + all active admins.
   - Deduplicates if same admin email appears twice; ignores inactive admins.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/phase6.test.ts`
Expected: FAIL because functions/module do not exist yet.

- [ ] **Step 3: Implement templates, `api/_lib/recipients.ts`, `api/shift-swaps.ts` & Demo-Parität**

- Create `api/_lib/recipients.ts` implementing `resolveSwapAdminEmails` (using `Set<string>` for deduplication, falling back to all active admins for each `teamId` that has no active team admin; if `teamIds` is empty, returning all active admins).
- Add the 3 email builders in `shared/mailTemplates.ts` reusing `wrapDachserHtmlLayout`, `escapeHtml`, and `fmtDate`.
- Update `api/shift-swaps.ts`:
  - Extend `getSettingsRow` to select `defaultState` and `notifyShiftSwap`.
  - In `POST`: load absences for both employees + settings, call `validateShiftSwapBlock` (reject with HTTP `409` if blocked), load `shiftTemplates`, and when `settings.notifyShiftSwap !== false` and `targetEmp.email`, send `buildShiftSwapColleagueRequestEmail` to `targetEmp.email` only (NO mail to admins).
  - In `PATCH colleague_approve`: load employees, both assignments, templates, settings; when `settings.notifyShiftSwap !== false`, resolve admins via `resolveSwapAdminEmails(allEmps, [reqEmp?.teamId, tgtEmp?.teamId])` and send `buildShiftSwapAdminApprovalEmail`.
  - In `PATCH colleague_reject`: when `settings.notifyShiftSwap !== false` and `reqEmp?.email`, send `buildShiftSwapDecisionEmail({ approved: false, decidedByRole: 'colleague', ... })` to `reqEmp.email`.
  - In `PATCH admin_approve`: replace inverted block check with `validateShiftSwapBlock`, compute `requesterOldShift`/`targetOldShift` BEFORE updating DB, perform swap, and when `settings.notifyShiftSwap !== false`, send `buildShiftSwapDecisionEmail({ approved: true, decidedByRole: 'admin', requesterOldShift, requesterNewShift: targetOldShift, targetOldShift, targetNewShift: requesterOldShift, colleagueHadApproved: swap.status === 'colleague_approved', adminNote, ... })` to deduplicated `[reqEmp?.email, tgtEmp?.email]`.
  - In `PATCH admin_reject`: when `settings.notifyShiftSwap !== false`, send `buildShiftSwapDecisionEmail({ approved: false, decidedByRole: 'admin', ... })` to deduplicated `[reqEmp?.email, tgtEmp?.email]`.
  - In `PATCH cancel`: send no email.
- Update `src/lib/apiClient.ts` (`createShiftSwapRequest` & `respondShiftSwapRequest` demo branches) to use `validateShiftSwapBlock` consistently.

- [ ] **Step 4: Run tests & typecheck**

Run: `npx vitest run tests/phase6.test.ts tests/mailTemplates.test.ts && npm run typecheck`
Expected: PASS, 0 TS errors.

- [ ] **Step 5: Commit**

```bash
git add api/_lib/recipients.ts shared/mailTemplates.ts api/shift-swaps.ts src/lib/apiClient.ts tests/phase6.test.ts
git commit -m "feat(shifts): add shift swap email notifications and cross-date block check parity"
```

---

### Task 3: Optional zuschaltbare Schichten im ICS-Kalenderabo (v1/v2-Tokens, `VTIMEZONE` & `CalendarExportModal`)

**Files:**
- Modify: `api/_lib/auth.ts:175-194` (`signCalendarFeedToken`, `verifyCalendarFeedToken`)
- Modify: `shared/ics.ts` (`BuildIcsCalendarOptions.shifts`, `VTIMEZONE Europe/Berlin`, active-only shift `VEVENT`s)
- Modify: `api/calendar.ts` (`POST` `includeShifts`, `GET` `includeShifts` + v2 token check + lazy shift queries)
- Modify: `src/lib/apiClient.ts` (`requestCalendarSubscription` + `includeShifts?: boolean`)
- Modify: `src/components/CalendarExportModal.tsx` (`shifts` prop, `initialScope`, `initialIncludeShifts`, Checkbox im ICS-Tab)
- Modify: `src/components/TeamCalendarView.tsx` (`shifts` Prop an `CalendarExportModal` durchreichen)
- Modify: `src/App.tsx` (`shifts` an `TeamCalendarView` übergeben)
- Test: `tests/phase6.test.ts`

**Interfaces:**
- Produces in `api/_lib/auth.ts`:
  - `signCalendarFeedToken(scope: string, targetId: string, includeShifts?: boolean): string`
  - `verifyCalendarFeedToken(scope: string, targetId: string, token: string | undefined, includeShifts?: boolean): boolean`
- Produces in `shared/ics.ts`:
  - `BuildIcsCalendarOptions.shifts?: { assignments: ShiftAssignment[]; templates: ShiftTemplate[]; allAbsences: Absence[]; settings: Pick<TeamSettings, 'defaultState'> }`
- Produces in `src/components/CalendarExportModal.tsx`:
  - `CalendarExportModalProps` extended with `shifts: ShiftPlanData; initialScope?: 'employee' | 'team' | 'all'; initialIncludeShifts?: boolean; initialSection?: 'ics' | 'csv'`

- [ ] **Step 1: Write failing tests in `tests/phase6.test.ts`**

Add tests covering:
1. `signCalendarFeedToken` / `verifyCalendarFeedToken`:
   - v1 token (`includeShifts=false`) verifies for `includeShifts=false` and FAILS for `includeShifts=true`.
   - v2 token (`includeShifts=true`) verifies for `includeShifts=true` and differs from v1 token.
2. `buildIcsCalendar` without `shifts` emits NO `VTIMEZONE` block (backwards compatibility).
3. `buildIcsCalendar` with `shifts`:
   - Emits exactly one `BEGIN:VTIMEZONE` with `TZID:Europe/Berlin` when ≥ 1 active shift exists.
   - Emits `DTSTART;TZID=Europe/Berlin:20270111T070000` / `DTEND;TZID=Europe/Berlin:20270111T153000`, `TRANSP:TRANSPARENT`, `X-MICROSOFT-CDO-BUSYSTATUS:FREE`, `CATEGORIES:Schichtplan`, and `SUMMARY:Schicht F: Markus Klein` (plus ` [HO]` on approved Homeoffice day).
   - Excludes shifts overridden by approved vacation, sick leave, or DE-RP holiday (`2027-05-27` Fronleichnam).
   - For overnight custom shift (`22:00` → `06:00` on `2027-01-11`), sets `DTSTART;TZID=Europe/Berlin:20270111T220000` and `DTEND;TZID=Europe/Berlin:20270112T060000`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/phase6.test.ts`
Expected: FAIL on v2 token signature and `buildIcsCalendar` shift output.

- [ ] **Step 3: Implement v1/v2 tokens, `shared/ics.ts`, `api/calendar.ts`, `apiClient.ts`, and `CalendarExportModal.tsx`**

- `api/_lib/auth.ts`: payload is `includeShifts ? \`ics:v2:${scope}:${targetId}:shifts\` : \`ics:v1:${scope}:${targetId}\``; verify passes `includeShifts` to `signCalendarFeedToken`.
- `shared/ics.ts`: import `resolveEffectiveShift`, `formatNetHours`, `buildHolidayMapForDates` from `./shifts.js`. Filter `shifts.assignments` to employees present in `employees` (or scoped subset passed by caller) whose `resolveEffectiveShift(...).status === 'active'`. Emit RFC-5545 `VTIMEZONE` for `Europe/Berlin` (STANDARD CET `+0100` `RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU`, DAYLIGHT CEST `+0200` `RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU`) when active shift events > 0. Format `YYYYMMDDTHHMM00` using `addOneDayIso(date)` when `endTime <= startTime`.
- `api/calendar.ts`: accept `includeShifts?: boolean` in `POST` (pass to `signCalendarFeedToken` and append `includeShifts=1` to params when true). In `GET`, read `includeShifts`, verify via `verifyCalendarFeedToken(scope, targetId, token, includeShifts)`, and only load `shiftTemplates` + `shiftAssignments` (+ `defaultState` from `teamSettings`) when `includeShifts` is true. Pass scoped `filteredAssignments` + full `absenceList` as `allAbsences` to `buildIcsCalendar`.
- `src/lib/apiClient.ts`: add `includeShifts?: boolean` to `requestCalendarSubscription`.
- `src/components/CalendarExportModal.tsx`: accept `shifts`, `initialScope`, `initialIncludeShifts`, `initialSection`. Add checkbox in ICS tab (*„Geplante Schichten mit ausliefern (Zeitfenster, Outlook-Status: Frei)“*), defaulting to `true` when switching to `employee` (unless user toggled manually) and `false` for `team`/`all`. Pass `includeShifts` to `requestCalendarSubscription` AND include scoped `shifts` in `handleDownloadIcs`.
- Pass `shifts` from `App.tsx` → `TeamCalendarView.tsx` → `CalendarExportModal.tsx`.

- [ ] **Step 4: Run tests & typecheck**

Run: `npx vitest run tests/phase6.test.ts tests/phase3.test.ts && npm run typecheck`
Expected: PASS, 0 TS errors.

- [ ] **Step 5: Commit**

```bash
git add api/_lib/auth.ts shared/ics.ts api/calendar.ts src/lib/apiClient.ts src/components/CalendarExportModal.tsx src/components/TeamCalendarView.tsx src/App.tsx tests/phase6.test.ts
git commit -m "feat(ics): support optional Europe/Berlin shift events with v2 signed feed tokens"
```

---

### Task 4: Excel-/CSV-Export für Schichten (Matrix & HR-Einzelzeilen) + UI-Buttons

**Files:**
- Modify: `shared/csvExport.ts` (`buildShiftPlanMatrixCsv`, `buildShiftAssignmentsCsv`)
- Modify: `src/components/ShiftPlanView.tsx` (`Excel-Export` & `ICS-Abo` Buttons + `CalendarExportModal` Einbindung)
- Modify: `src/components/CalendarExportModal.tsx` (3. CSV-Karte `Schichtliste <Jahr> (Einzelbuchungen)`)
- Modify: `src/App.tsx` (`mode` Prop an `ShiftPlanView` durchreichen für `CalendarExportModal`)
- Test: `tests/phase6.test.ts`

**Interfaces:**
- Consumes: `partitionEmployeesForShiftPlan`, `resolveEffectiveShift`, `aggregateShiftCountsByDay`, `buildHolidayMapForDates`, `getIsoWeekNumber` from `shared/shifts.js`; `getIsoWeekday` from `shared/holidays.js`; `CalendarExportModal` from Task 3.
- Produces in `shared/csvExport.ts`:
  - `buildShiftPlanMatrixCsv(params: { dates: string[]; employees: Employee[]; groups: ShiftGroup[]; assignments: ShiftAssignment[]; templates: ShiftTemplate[]; absences: Absence[]; settings: TeamSettings; teams: Team[] }): string`
  - `buildShiftAssignmentsCsv(params: { employees: Employee[]; teams: Team[]; assignments: ShiftAssignment[]; templates: ShiftTemplate[]; absences: Absence[]; settings: TeamSettings; year: number }): string`

- [ ] **Step 1: Write failing tests in `tests/phase6.test.ts`**

Add tests covering:
1. `buildShiftPlanMatrixCsv`:
   - Starts with UTF-8 BOM `\uFEFF`, uses `;` separator.
   - Places Backoffice employees (`Bereich = Backoffice`) before Standard employees (`Bereich = Standard`).
   - Shows `F (07:00-15:30) [HO]` on Homeoffice workday, `Krank (geplant: S)` on overridden sick day, `Feiertag` on DE-RP holiday, and computes `Aktive Schichten` + `Netto-Stunden` excluding overridden shifts.
   - Appends matrix footer rows in strict order (`BO1`, `BO2`, `F`, `FF`, `S`, `M`) with `0 (!)` when `isWarningZero === true`.
   - Neutralizes formula injection (`=CMD()` in group/custom label starts with `'=CMD()`).
2. `buildShiftAssignmentsCsv`:
   - Filters to requested `year` and provided `employees`.
   - Active shift shows `Status = Aktiv` and `Netto (Std.) = 8`; absence-overridden shift shows `Status = Überlagert (Krank)` and `Netto (Std.) = 0`.
   - Neutralizes formula injection in `Notiz` (`+SUM(A1)` → `'+SUM(A1)`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/phase6.test.ts`
Expected: FAIL because `buildShiftPlanMatrixCsv` and `buildShiftAssignmentsCsv` are not exported.

- [ ] **Step 3: Implement CSV builders and wire UI buttons**

- Implement `buildShiftPlanMatrixCsv` and `buildShiftAssignmentsCsv` in `shared/csvExport.ts` using existing `toCsvDocument`, `escapeCsvCell`, `formatDateDeCsv`, `formatNumberDeCsv`, and `WEEKDAY_SHORT`.
- In `src/components/ShiftPlanView.tsx`:
  - Add `mode: AppMode` prop.
  - Add `Excel-Export` button (`FileSpreadsheet` icon) in the toolbar (`no-print`) downloading `schichtplan-<year>-<month|kw>.csv` from `buildShiftPlanMatrixCsv`.
  - Add `ICS-Abo` button (`CalendarPlus` icon) opening `CalendarExportModal` with `initialScope="employee"`, `initialIncludeShifts={true}`, `initialSection="ics"`, `initialYear={year}`, `initialTeamId={selectedTeamId}`.
- In `src/components/CalendarExportModal.tsx`:
  - Add 3rd download button in CSV tab: **`Schichtliste ${csvYear} (Einzelbuchungen)`** calling `buildShiftAssignmentsCsv` for the selected team & year.
- Pass `mode={mode}` to `ShiftPlanView` in `src/App.tsx`.

- [ ] **Step 4: Run tests & typecheck**

Run: `npx vitest run tests/phase6.test.ts tests/phase3.test.ts && npm run typecheck`
Expected: PASS, 0 TS errors.

- [ ] **Step 5: Commit**

```bash
git add shared/csvExport.ts src/components/ShiftPlanView.tsx src/components/CalendarExportModal.tsx src/App.tsx tests/phase6.test.ts
git commit -m "feat(shifts): add Excel/CSV matrix & detail exports and ICS shortcut in ShiftPlanView"
```

---

### Task 5: Dashboard-Direktfreigabe, Kollegen-Tausch-Karte, Historie-Filter & Abschluss-Dokumentation

**Files:**
- Modify: `src/components/DashboardView.tsx`
- Modify: `src/App.tsx`
- Modify: `STATUS.md`

**Interfaces:**
- Consumes: `handleRespondShiftSwap` from `src/App.tsx`; `formatShiftLabelForEmail` from `shared/shifts.ts` (for concise shift summary in dashboard cards).
- Produces: updated `DashboardViewProps` with `onRespondShiftSwap: (id: string, action: 'colleague_approve' | 'colleague_reject' | 'cancel' | 'admin_approve' | 'admin_reject') => Promise<void>`.

- [ ] **Step 1: Wire `onRespondShiftSwap` and Admin `Übersicht` sidebar badge in `src/App.tsx`**

- Pass `onRespondShiftSwap={handleRespondShiftSwap}` to `DashboardView`.
- Update the Admin badge on the **`Übersicht`** nav button to display `pendingCount + openSwapCount` when `> 0`.

- [ ] **Step 2: Implement Dashboard cards & Historie filter in `src/components/DashboardView.tsx`**

- Add `CalendarClock` and `ArrowLeftRight` icon imports from `lucide-react`.
- Add `onRespondShiftSwap` prop and local `swapBusyId` / `swapActionError` state.
- Directly below `MyWeekShiftsCard`, render **„Offene Schichttausch-Anfragen an mich (<N>)“** (only when `incomingColleagueSwaps.length > 0`, i.e., `targetEmployeeId === currentUser.id && status === 'pending_colleague'`) with requester name, dates + shift descriptions, note, inline error display, and 1-click **`Zustimmen`** (`colleague_approve`) & **`Ablehnen`** (`colleague_reject`).
- Directly below the Admin absence approval section (only when `currentUser.role === 'admin' && openAdminSwaps.length > 0`), render **„Offene Schichttausch-Freigaben (<N>)“** showing both participants, dates + shift descriptions, status badge (`Kollege zugestimmt` vs. `Wartet auf Kollege`), note, inline error display, and 1-click **`Freigeben & tauschen`** (or **`Direkt freigeben`**) + **`Ablehnen`**.
- In Historie category `<select>`, add `<option value="shift">Schichtplan</option>` and map `entry.category === 'shift'` to `CalendarClock`.

- [ ] **Step 3: Run full quality gates (`verification-before-completion`)**

Run: `npm run typecheck && npm test && npm run build`
Expected: All 3 exit 0; note exact passing test count (e.g. `N/N`).

- [ ] **Step 4: Update `STATUS.md` for `v0.7.0` (Phase 6)**

- Bump `Version` to `0.7.0`, `Letzte Aktualisierung: 2026-12-31`.
- Add `### Phase 6: Verzahnung des Schichtplans (E-Mail, ICS, Excel & Dashboard)` with checked items.
- Add `### 0.7.0 – 2026-12-31` changelog entry with the **exact** verified Vitest test count from Step 3.
- Re-run `npm run typecheck && npm test && npm run build` after editing `STATUS.md` if needed (or confirm clean status) and verify `git status`.

- [ ] **Step 5: Commit**

```bash
git add src/components/DashboardView.tsx src/App.tsx STATUS.md
git commit -m "feat(dashboard): add shift swap quick-approvals, history filter and v0.7.0 status"
```
