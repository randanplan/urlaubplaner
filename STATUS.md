# STATUS.md – Projektstatus & Roadmap

> **Hinweis für KI-Agenten:** Diese Datei ist die verbindliche Single Source of Truth für den Projektstand und muss nach jedem abgeschlossenen Arbeitsschritt aktualisiert werden (siehe `AGENTS.md`).

- **Projekt:** Urlaubsplanner (DACHSER SE · Niederlassung Koblenz, `DE-RP`)
- **Version:** `0.7.2`
- **Letzte Aktualisierung:** 2027-01-01
- **Aktueller Modus:** Live-Betrieb (Neon Postgres, Region `fra1`)

---

## Live-Deployment

| Eigenschaft | Wert |
| :--- | :--- |
| Hoster | Vercel (`randanplan's projects`) |
| Projektname | `urlaubsplanner` |
| Projekt-ID | `prj_6kZW8hyarOzcsHmf4DxIS8uGPqpX` |
| Production Branch | `main` |
| Deployment-ID | `dpl_5RXjCWkELR1otia2sY461atm4UwS` |
| Datenbank | Neon Postgres (`urlaubsplanner-db`, Store `store_yOGxhuAJ9OuZxDQy`, Free Tier, `fra1`) |
| Region | Frankfurt (`fra1`) |
| Live-URL | https://urlaubsplanner-two.vercel.app |
| Team-Alias | https://urlaubsplanner-randanplans-projects.vercel.app |
| Health-Check | https://urlaubsplanner-two.vercel.app/api/health (`{"ok":true,"mode":"postgres","dbInitialized":true,"defaultState":"DE-RP"}`) |
| SSO-Schutz | Deaktiviert (Zugriffsschutz über App-Login) |

---

## Architektur-Entscheidungen (ADR)

| Nr. | Thema | Entscheidung | Begründung |
| :--- | :--- | :--- | :--- |
| ADR-01 | Frontend-Stack | Vite 6 + React 19 + TypeScript (`strict`) + Tailwind CSS v4 | Konsistent mit bestehenden Projekten (`mastnavi`, `frontend`), sehr schnelle Builds |
| ADR-02 | API & Datenbank | Vercel Serverless Functions (`/api/*`) + Drizzle ORM + `@neondatabase/serverless` | Neon-Integration bereits im Vercel-Team vorhanden; minimaler Cold-Start |
| ADR-03 | Auth-Modell | Eigenes Login mit `crypto.scrypt` + HMAC-signiertem `HttpOnly`-Cookie | Kein externer Auth-Provider nötig; Admin pflegt Mitarbeiter & Kontingente zentral |
| ADR-04 | Rollenmodell | 2 Rollen: `admin` und `employee` | Schlanke 1-Klick-Freigabe ohne mehrstufige Genehmigungshierarchie |
| ADR-05 | Feiertage | `shared/holidays.ts` mit `DE-RP` (11 Feiertage) als Standard | Reine, testbare TS-Logik ohne Node-/DOM-Abhängigkeiten; identisch in Client & API |
| ADR-06 | Konfliktbehandlung | *Soft-Warnings* statt harter Sperre | Überschneidungen, Vertretungskonflikte & Mindestbesetzung werden klar gewarnt; Admin behält Entscheidungsgewalt |
| ADR-07 | Demo-Modus | Automatischer Fallback bei fehlender `DATABASE_URL` | Sofort interaktiv auf Vercel testbar, bevor Neon-DB verknüpft wird |
| ADR-08 | Schichtplan-Modul | Separates Modul (`shared/shifts.ts`, `api/shifts.ts`, `api/shift-swaps.ts`, 9/12 Vercel-Routen) mit harten Sperren bei Urlaub/Krank/Feiertag, Homeoffice-Erlaubnis, oben fixiertem Backoffice (`BO1`/`BO2`) & Standard-Rotation `F → FF → S → M` | Klare Trennung von Urlaubs- und Schichtlogik bei gemeinsamer Abwesenheits-Datenbasis und automatischer Überlagerung |
| ADR-09 | Schichttausch-Semantik | Tausch auch über verschiedene Tage: Jede Person bleibt auf ihrem **eigenen** Datum, nur die Schichtdefinitionen werden getauscht; Sperrprüfung (`validateShiftSwapBlock`) daher nur auf dem jeweils eigenen Tag (Feiertag/genehmigte Abwesenheit), Homeoffice erlaubt | Entspricht der Praxis in Koblenz und vermeidet falsche Sperren durch Abwesenheiten am „fremden“ Tag |
| ADR-10 | ICS-Abo mit Schichten | Optionaler Parameter `includeShifts=1` mit getrennten HMAC-Tokens (`ics:v1:<scope>:<id>` ohne, `ics:v2:<scope>:<id>:shifts` mit Schichten); Schicht-Events mit `VTIMEZONE Europe/Berlin` und Outlook-Status **Frei** (`TRANSP:TRANSPARENT`) | Bestehende v1-Abos bleiben gültig, können aber nicht nachträglich um Schichtdaten erweitert werden; Schichten blockieren keine Outlook-Verfügbarkeit |
| ADR-11 | Admin-Empfänger Schichttausch | Admin-Mails pro Team der Beteiligten, Fallback auf alle aktiven Admins, dedupliziert (`api/_lib/recipients.ts`); eigener Schalter `notify_shift_swap` (Standard: an); Admins erst nach Kollegen-Zustimmung benachrichtigt | Keine Mailflut bei unbeantworteten Anfragen; teamübergreifende Tausche erreichen trotzdem alle zuständigen Admins |

---

## Phasen-Roadmap

### Phase 1: MVP, Dokumentation & Vercel-Grundgerüst
- [x] `README.md`, `STATUS.md` und `AGENTS.md` angelegt
- [x] Projektkonfiguration (`package.json`, `tsconfig.*`, `vite.config.ts`, `vitest.config.ts`, `drizzle.config.ts`, `vercel.json`)
- [x] Reine RLP-Feiertags-, Urlaubskonto- & Konflikt-Engine (`shared/types.ts`, `shared/holidays.ts`)
- [x] Vitest-Unit-Test-Suite (`tests/holidays.test.ts` – 12/12 Tests bestanden)
- [x] Drizzle-Schema (`api/_lib/schema.ts`) & 5 Vercel Serverless Endpoints (`api/*.ts`)
- [x] Frontend-UI (Login, Dashboard/Urlaubskonto, Team-Kalender/Timeline, Antrag-Modal mit Live-Vorschau, Admin-Bereich)
- [x] Qualitäts-Gates lokal bestanden (`typecheck`, `test`, `build`)
- [x] Vercel-Projekt `urlaubsplanner` (`fra1`) erstellt, deployed & Health-Endpoint verifiziert

### Phase 2: Produktive Neon-DB & Sicherheitshärtung
- [x] Neon Postgres über Vercel-Marketplace mit `urlaubsplanner` verbunden (`DATABASE_URL`, `urlaubsplanner-db`, Free Tier, `fra1`)
- [x] `JWT_SECRET` & `APP_DEFAULT_STATE=DE-RP` in Vercel Environment Variables gesetzt (Production, Preview & Development)
- [x] Schema idempotent ausgerollt (`api/_lib/bootstrap.ts` synchron zu `api/_lib/schema.ts`)
- [x] Automatischer Admin-Bootstrap (`admin@team-rlp.de`) inkl. Standard-Team & RLP-Einstellungen beim Erststart
- [x] Passwort-Änderung durch eingeloggte Mitarbeiter & Admin-Reset-Flow ergänzen
- [x] Einfaches Audit-Log (`audit_logs`-Tabelle, `absences.history`, Vorher→Nachher-Diffs bei Kontingenten/Mitarbeitern/Einstellungen & komplette UI-Historie) umgesetzt
- [x] Rate-Limiting / Login-Lockout für `/api/auth` umgesetzt (`auth_rate_limits` in Neon Postgres, HTTP `429` + `Retry-After`)

### Phase 3: Exporte & Benachrichtigungen
- [x] ICS-Kalenderabo (Outlook / Google / Apple Calendar) pro Team oder Mitarbeiter (`api/calendar.ts`, `shared/ics.ts`, `CalendarExportModal.tsx`)
- [x] CSV- / Excel-Export der Jahresübersicht & Einzelbuchungen für HR / Lohnbuchhaltung (`shared/csvExport.ts`, UTF-8 BOM + `;` + Formelschutz)
- [x] E-Mail-Benachrichtigungen bei neuen Anträgen, Änderungen, Freigaben & Ablehnungen (`api/_lib/mailer.ts`, `shared/mailTemplates.ts` – Resend als vorübergehender Standard + Microsoft 365 Graph API & SMTP vorbereitet)
- [x] Optional: Schulferien Rheinland-Pfalz (2025–2028) als dezente Hintergrund-Markierung im Team-Kalender (`shared/schoolHolidays.ts`)
- [x] GitHub-Repository angebunden (`https://github.com/randanplan/urlaubplaner` – `release/v0.2.1` & `release/v0.2.2` in `main` gemerged, `main` ist aktiver Vercel Production Branch)

### Phase 4: Praxis-Funktionen für den Alltag (Koblenz)
- [x] Vertretungs-Benachrichtigung per E-Mail bei Freigabe & Dashboard-Karte **„Meine kommenden Vertretungen“**
- [x] Jahreswechsel-Assistent (Resturlaub-Übertrag mit optionaler Obergrenze, Live-Vorschau & Audit-Log)
- [x] Druck- / PDF-Export für Team-Kalender (Querformat) & einzelner DACHSER-Urlaubsschein (A4)
- [x] Konfigurierbare E-Mail-Auslöser (`notify_on_new_request`, `notify_on_decision`, `notify_substitute`) & **`Test-Mail senden`**-Button im Admin-Bereich

### Phase 5: Schichtplan-Modul (zusätzlich zum Team-Kalender)
- [x] Domain-Engine (`shared/shifts.ts`, `tests/shifts.test.ts`): 6 Standard-Schichttypen (`BO1`, `BO2`, `F`, `FF`, `S`, `M`, jeweils inkl. 30 Min. Pause) mit Farbkreis-Tertiärfarben + individuelle Zeitfenster (`IND`)
- [x] Datenbank-Schema & idempotenter Bootstrap (`shift_templates`, `shift_groups`, `shift_rotations`, `shift_assignments`, `shift_swap_requests`)
- [x] Serverless API (`api/shifts.ts`, `api/shift-swaps.ts` – gesamt 9/12 Routen) inkl. Demo-Modus-Parität (`src/lib/apiClient.ts`, `api/_lib/seedData.ts`)
- [x] Schichtplan-Ansicht (`ShiftPlanView.tsx`, `ShiftCellModal.tsx`): Monatsansicht Mo–So + KW-Filter, Backoffice oben fixiert, eigene Zeile hervorgehoben, Homeoffice-Badge, Abwesenheits-Überlagerung, standardmäßig eingeklappte Matrix-Fußzeile (`BO1`, `BO2` | `F`, `FF`, `S`, `M`) mit roter `⚠ 0`-Warnung und A4-Querformat-Druckansicht
- [x] Backoffice-Gruppen (`fest` vs. `BO1 ↔ BO2`), Standard-Rotation (`F → FF → S → M`), optional 2-stufiger Schichttausch mit direkter Admin-Freigabe (`ShiftRotationModal.tsx`, `ShiftSwapModal.tsx`), Schichttypen-Verwaltung (`ShiftTemplatesAdminSection.tsx`) und Dashboard-Wochenkarte (`MyWeekShiftsCard.tsx`)

### Phase 6: Verzahnung des Schichtplans (E-Mail, ICS, Excel & Dashboard)
- [x] E-Mail-Benachrichtigungen bei Schichttausch (Kollege bei Anfrage, Admins nach Zustimmung, beide Parteien bei Admin-Entscheidung, Antragsteller bei Kollegen-Ablehnung; keine Mail bei Storno) mit eigenem Admin-Schalter `notify_shift_swap`
- [x] Sperrprüfung beim Tausch auf den jeweils eigenen Tag korrigiert (`validateShiftSwapBlock`, API & Demo-Modus)
- [x] Optionale Schichten im ICS-Abo (`includeShifts=1`, v1/v2-Tokens, `VTIMEZONE Europe/Berlin`, Outlook-Status Frei, überlagerte Schichten ausgeblendet)
- [x] Excel-/CSV-Exporte: Schichtplan-Matrix (`Excel-Export` im Schichtplan) & Schichtliste (Einzelbuchungen) im Export-Dialog, inkl. Formel-Injection-Schutz
- [x] `ICS-Abo`-Schnellzugriff im Schichtplan, Dashboard-Karten „Offene Schichttausch-Anfragen an mich“ & „Offene Schichttausch-Freigaben“ (1-Klick), Admin-Badge `Übersicht` inkl. Schichttausche, Historie-Filter `Schichtplan`
- [x] Weiterhin **9/12** Vercel-Routen (neue Helfer ausschließlich in `api/_lib/`)

### Phase 7: UI-Feinschliff, Mobile-Tabellen, Admin-Tabs & Barrierefreiheit
- [x] Doppelten CTA entfernt: einzige Sticky-Aktion im Header (`App.tsx`), redundanten Mobil-Button in `DashboardView.tsx` entfernt
- [x] Responsive Tabellen: mobile Kartenansicht (`md:hidden`) & opake, rechts `sticky` fixierte Aktionsspalte auf Tablet/Desktop (`AdminView.tsx`, `DashboardView.tsx`)
- [x] Kompakter Leerzustand für `Offene Freigaben (0)` als schmale smaragdgrüne Statusleiste (`DashboardView.tsx`)
- [x] Admin-Bereich in sticky WAI-ARIA-Tabs strukturiert (`Mitarbeiter`, `Teams`, `Schichttypen`, `Einstellungen`, `E-Mail` mit Pfeiltasten-/Home-/End-Steuerung)
- [x] Zentrale `ModalOverlay`-Komponente (`role="dialog"`, `aria-modal="true"`, gestapelter Fokusfang, `Escape`, Fokus-Rückgabe, `data-autofocus`, pointer-sicherer Light-Dismiss) für alle 10 Modals & Mobil-Drawer; `aria-live="polite"`-Toast-Region in `App.tsx` inkl. Pause bei Hover/Fokus
- [x] Compositor-sichere Einblend- & Drawer-Animationen (`opacity`/`transform`) mit `@media (prefers-reduced-motion)`-Respekt und sanften Fortschrittsbalken (`src/index.css`, `DashboardView.tsx`)

---

## Bekannte Einschränkungen & Nächste Schritte

1. **Initiales Admin-Passwort ändern:** Der beim Erststart angelegte Account (`admin@team-rlp.de`) sollte direkt nach dem ersten Login über **Passwort ändern** (Sidebar) mit einem eigenen Passwort versehen werden.
2. **GitHub-Branch-Stand:** Alle bisherigen Release-Branches wurden in `main` gemerged und aufgeräumt; `main` ist der einzige aktive Branch und der Vercel Production Branch.
3. **E-Mail-Betrieb:** Resend ist im Testmodus live aktiv (`RESEND_API_KEY` + `MAIL_TEST_OVERRIDE_TO`). Für den späteren Umstieg auf das Microsoft 365 Firmenpostfach genügen die `M365_*`- oder `SMTP_*`-Variablen in Vercel (inkl. sofortigem Check per **`Test-Mail senden`** im Admin-Bereich).

---

## Changelog

### `0.7.2` – 2027-01-01 (Governance: Git-, Merge-, Push- & Deployment-Regeln)
- **`AGENTS.md`:** Neuen Abschnitt **„6. Git-, Merge-, Push- & Deployment-Regeln“** ergänzt (Branch-Schwelle & `.worktrees/`, Conventional Commits & SemVer, lokale Commit-/Merge-Autonomie mit Freigabepflicht für `git push origin main`, `--ff-only`/Squash + Branch-Cleanup, Force-Push-/Secret-Schutzregeln, Rebase-Konfliktstopp, `/api/health`-Check nach Push sowie additive/idempotente DB-Schema-Änderungen).

### `0.7.1` – 2027-01-01 (Phase 7: UI-Feinschliff, Mobile-Tabellen, Admin-Tabs & Barrierefreiheit)
- **Einziger Sticky-CTA (`src/App.tsx`, `src/components/DashboardView.tsx`):** Doppelten „Abwesenheit eintragen“-Button im Dashboard entfernt; die Sticky-Kopfzeile zeigt mobil kompakt `Antrag` und ab `sm:` `Abwesenheit eintragen`.
- **Responsive Tabellen (`src/components/AdminView.tsx`, `src/components/DashboardView.tsx`):** Auf kleinen Displays werden Mitarbeiter & Abwesenheitsanträge als Karten gerendert; ab `md:` (inkl. 960px) bleibt die Aktionsspalte rechts opak `sticky` sichtbar, ergänzt um `scope="col"` und eindeutige `aria-label`s.
- **Kompakter Leerzustand (`src/components/DashboardView.tsx`):** „Offene Freigaben (0)“ erscheint als schmale grüne Statusleiste; leere Filter-/Vertretungszustände wurden kompakter gepolstert.
- **Admin-Tabs (`src/components/AdminView.tsx`, `src/lib/a11y.ts`):** Die fünf Admin-Bereiche (`Mitarbeiter`, `Teams`, `Schichttypen`, `Einstellungen`, `E-Mail`) sind über eine sticky Tab-Leiste mit `ArrowLeft`/`ArrowRight`/`Home`/`End`-Unterstützung erreichbar; Formularstände bleiben beim Tab-Wechsel erhalten.
- **Barrierefreiheit & Animationen (`src/components/ModalOverlay.tsx`, `src/index.css`, `src/App.tsx`, alle Modals):** Alle Modals und der mobile Drawer nutzen `ModalOverlay` (`role="dialog"`, `aria-modal="true"`, gestapelter Fokusfang, `Escape`-Schließen, Fokus-Rückgabe, pointer-sicherer Light-Dismiss); explizite `htmlFor`/`id`-Labels und `role="alert"`-Fehler in `AbsenceModal` & `PasswordModal`; dauerhaft gemountete `aria-live="polite"`-Toast-Region mit Schließen-Button und Hover-/Fokus-Pause; dezente `opacity`/`transform`-Animationen mit `prefers-reduced-motion`-Unterstützung und Druck-Deaktivierung.
- **Qualitätssicherung:** `tests/a11y.test.ts` (+8 Tests → **66/66 Vitest-Tests** in 9 Dateien bestanden), `npm run typecheck` und `npm run build` ohne Fehler; weiterhin **9/12** Vercel-Routen.

### `0.7.0` – 2026-12-31 (Phase 6: Verzahnung des Schichtplans)
- **E-Mail-Benachrichtigungen (`shared/mailTemplates.ts`, `api/shift-swaps.ts`, `api/_lib/recipients.ts`, `api/settings.ts`, `AdminView.tsx`):** 3 neue HTML-escapte Mail-Vorlagen für Schichttausch-Anfrage, Admin-Freigabe und Entscheidung; 4. Admin-Schalter **„Schichttausch“** (`notify_shift_swap`, Standard: an); alle Mail-Trigger fehlertolerant (Tausch wird nie durch Mailfehler blockiert).
- **Sperrprüfung korrigiert (`shared/shifts.ts`):** `validateShiftSwapBlock` prüft Feiertage/genehmigte Abwesenheiten nur am jeweils eigenen Tag – gilt serverseitig und im Demo-Modus.
- **ICS-Abo mit Schichten (`shared/ics.ts`, `api/calendar.ts`, `api/_lib/auth.ts`, `CalendarExportModal.tsx`):** Checkbox „Geplante Schichten mit ausliefern“, `VTIMEZONE Europe/Berlin`, Outlook-Status **Frei**, Nachtschicht-Umbruch, `[HO]`-Kennzeichnung; getrennte v1/v2-Tokens.
- **Excel-/CSV-Exporte (`shared/csvExport.ts`, `ShiftPlanView.tsx`, `CalendarExportModal.tsx`):** `buildShiftPlanMatrixCsv` (Backoffice oben, Feiertage, „Krank (geplant: S)“, Besetzungs-Fußzeile mit `0 (!)`) und `buildShiftAssignmentsCsv` (Status, Netto-Stunden, Quelle) – UTF-8-BOM, `;`-Trenner, Formel-Injection-Schutz.
- **Dashboard (`DashboardView.tsx`, `App.tsx`):** 1-Klick-Karten für Kollegen-Zustimmung und Admin-Freigabe von Schichttauschen (inkl. Inline-Fehleranzeige), Admin-Badge `Übersicht` = offene Anträge + Schichttausche, Historie-Filter **„Schichtplan“**.
- **Umbenennung (`index.html`, `App.tsx`, `LoginView.tsx`, `CalendarExportModal.tsx`, `AdminView.tsx`, `api/calendar.ts`, `shared/ics.ts`, `shared/mailTemplates.ts`, `api/_lib/mailer.ts`, `shared/printDocuments.ts`):** App-/Seitentitel, E-Mails, Druckansicht sowie CSV-/ICS-Export-Dateinamen auf **„Team-Kalender“** (`team-kalender-*`) umgestellt; Sidebar-Eintrag & Breadcrumb für den Abwesenheitskalender von **„Team-Kalender“** in **„Urlaubsplaner“** umbenannt (Cookies, `localStorage`-Keys und ICS-Event-UIDs bleiben abwärtskompatibel unverändert).
- **Qualitätssicherung:** `tests/phase6.test.ts` (+13 Tests → **58/58 Vitest-Tests** bestanden), `npm run typecheck` und `npm run build` ohne Fehler; weiterhin **9/12** Vercel-Routen.

### `0.6.0` – 2026-12-30 (Phase 5: Schichtplan-Modul zusätzlich zum Team-Kalender)
- **Schichtplan-Engine (`shared/shifts.ts`, `shared/types.ts`, `tests/shifts.test.ts`):**
  - 6 vorkonfigurierte Standard-Schichttypen (immer inkl. 30 Min. Pause → 8,0 Std. netto) mit klassischer Farbkreis-/Tertiärfarben-Palette für klare visuelle Trennung: **Backoffice 1** (`BO1`, `06:00–14:30`, `#0D9488`), **Backoffice 2** (`BO2`, `08:00–16:30`, `#4F46E5`), **Früh** (`F`, `07:00–15:30`, `#65A30D`), **Früh-Früh** (`FF`, `06:00–14:30`, `#1D4ED8`), **Spät** (`S`, `08:30–17:00`, `#EA580C`), **Mittel** (`M`, `08:00–16:30`, `#D97706`) sowie **Individuelle Zeitfenster** (`IND`, `#A21CAF`).
  - Backoffice-Mitarbeiter (`BO1`/`BO2`) werden getrennt verwaltet (`fest` oder `BO1 ↔ BO2` wöchentlich rotierend) und im Schichtplan immer ganz oben fixiert; Standard-Schichten rotieren automatisch im Muster **`F → FF → S → M`**.
  - **Harte Sperre** an Feiertagen (`DE-RP`) und genehmigten Abwesenheiten (`Urlaub`, `Krank`, `Sonderurlaub`, `Gleitzeit`), während **Homeoffice (`remote`)** regulär eine Schichtzuweisung mit `HO`-Badge erlaubt. Nachträgliche Abwesenheiten überlagern bestehende Schichten sofort (bleiben bei Storno im Hintergrund erhalten).
- **Datenbank, API & Demo-Modus (`api/_lib/schema.ts`, `api/_lib/bootstrap.ts`, `api/shifts.ts`, `api/shift-swaps.ts`, `src/lib/apiClient.ts`):**
  - 5 neue Tabellen idempotent im DB-Bootstrap ausgerollt inkl. Erst-Seed der 6 Standard-Schichten; 2 neue Serverless-Routen (gesamt **9/12** Hobby-Limit) mit serverseitiger Sperr-/Rollenprüfung, Audit-Log und vollständiger Demo-Modus-Parität.
- **UI & Druckansicht (`ShiftPlanView.tsx`, `ShiftCellModal.tsx`, `ShiftRotationModal.tsx`, `ShiftSwapModal.tsx`, `ShiftTemplatesAdminSection.tsx`, `MyWeekShiftsCard.tsx`, `App.tsx`, `DashboardView.tsx`, `AdminView.tsx`, `index.css`):**
  - Monatsansicht (Mo–So) mit KW-Filter, Team-Filter, Suche, Mitarbeiter-Zeilenfarben aus dem Urlaubsplan (`emp.color` via `hexToRgba`), hervorgehobener eigener Zeile (`Ich`), standardmäßig eingeklappter Matrix-Fußzeile in fester Reihenfolge (`BO1`, `BO2` | `F`, `FF`, `S`, `M`) inkl. rotem **`⚠ 0`**-Warnchip bei Ausfällen durch Urlaub/Krankheit sowie A4-Querformat-Druckansicht per Button.
  - Optional 2-stufiger Schichttausch (Kollegen-Zustimmung + jederzeit direkte 1-Klick-Freigabe durch Admin), Schichttypen-Verwaltung im Admin-Bereich und kompakte Wochenkarte **„Meine Schichten diese Woche“** auf dem Dashboard.
- **Qualitätssicherung:** `tests/shifts.test.ts` (+6 Tests → **45/45 Vitest-Tests** bestanden), `npm run typecheck` und `npm run build` ohne Fehler.

### `0.5.0` – 2026-12-30 (Phase 4: Vertretungen, Jahreswechsel, Druck/PDF & Mail-Steuerung)
- **Vertretungs-Benachrichtigung & Übersicht (`shared/mailTemplates.ts`, `api/absences.ts`, `src/components/DashboardView.tsx`):**
  - Bei Freigabe einer Abwesenheit (inkl. Direkt-Freigabe & „Speichern & freigeben“) erhält die eingetragene Vertretung automatisch eine DACHSER-Info-Mail (`buildSubstituteNotificationEmail`).
  - Neue Dashboard-Karte **„Meine kommenden Vertretungen“** zeigt alle anstehenden Vertretungen klickbar an.
- **Jahreswechsel-Assistent (`shared/carryover.ts`, `api/employees.ts`, `src/components/CarryoverModal.tsx`, `src/components/AdminView.tsx`):**
  - Neuer **`Jahreswechsel`**-Assistent berechnet offenen Resturlaub pro Mitarbeiter (`fromYear → toYear`), unterstützt eine optionale maximale Übertrags-Obergrenze sowie manuelle Einzelanpassungen und schreibt alle Änderungen gesammelt ins Audit-Log (`action: 'apply_carryover'`).
- **Druck- / PDF-Ansicht (`src/index.css`, `shared/printDocuments.ts`, `TeamCalendarView.tsx`, `AbsenceDetailModal.tsx`, `App.tsx`):**
  - **`Drucken / PDF`** im Team-Kalender mit sauberem `@media print`-Querformat-Layout und DACHSER-Druckkopf.
  - **`Urlaubsschein / PDF`** im Detail-Modal erzeugt einen druckfertigen A4-Urlaubsschein im DACHSER-Design (inkl. Status, Zeitraum, Abzug, Vertretung, Notizen & Unterschriftszeilen).
- **E-Mail-Steuerung & Test-Mail (`api/_lib/schema.ts`, `api/_lib/bootstrap.ts`, `api/settings.ts`, `AdminView.tsx`):**
  - 3 konfigurierbare Mail-Auslöser (`notify_on_new_request`, `notify_on_decision`, `notify_substitute`, idempotent migriert) sowie **`Test-Mail senden`**-Button (`POST /api/settings`, `action: 'test_email'`) im Admin-Bereich.
- **Tests & Qualitätssicherung:** Neue Testsuite `tests/phase4.test.ts` (+4 Tests → **39/39 Vitest-Tests** bestanden), `npm run typecheck` und `npm run build` ohne Fehler.

### `0.4.1` – 2026-12-29 (Phase 3 abgeschlossen: E-Mail-Benachrichtigungen)
- **Multi-Provider-Mailer (`api/_lib/mailer.ts`):**
  - Unterstützt **Resend** (`RESEND_API_KEY`, optional `MAIL_TEST_OVERRIDE_TO` für Testmodus mit `onboarding@resend.dev`) als sofort nutzbare Übergangslösung sowie nahtloses Umschalten auf ein **Microsoft 365 Firmenpostfach** über **Microsoft Graph API** (`M365_TENANT_ID`, `M365_CLIENT_ID`, `M365_CLIENT_SECRET`, `M365_SENDER_EMAIL`) oder **Office-365-SMTP** (`SMTP_HOST=smtp.office365.com`, `nodemailer`, STARTTLS) per `MAIL_PROVIDER`.
  - Fehlerresistent (`try/catch` + Timeout): Ein nicht konfigurierter oder ausgefallener Mailserver blockiert niemals Anträge oder Freigaben.
- **DACHSER-Mail-Templates & Trigger (`shared/mailTemplates.ts`, `api/absences.ts`):**
  - HTML- und Klartext-Vorlagen im DACHSER-Design (`#003B7A` / `#FBBA00`, HTML-escaped) für **neue Anträge** (an Admins, inkl. Konflikthinweisen), **geänderte Mitarbeiter-Anträge** (erneute Freigabe) sowie **Freigaben & Ablehnungen** (an den Mitarbeiter, inkl. Admin-Notiz).
- **Status-Anzeige & Dokumentation (`api/health.ts`, `src/components/AdminView.tsx`, `.env.example`):**
  - `/api/health` liefert `mail: { configured, provider, testOverrideActive }` ohne Secrets; neue Status-Karte **„E-Mail-Benachrichtigungen“** im Admin-Bereich.
- **Tests & Qualitätssicherung:** Neue Testsuite `tests/mailTemplates.test.ts` (+4 Tests → **35/35 Vitest-Tests** bestanden), `npm run typecheck` und `npm run build` ohne Fehler.

### `0.4.0` – 2026-12-29 (Phase 3 gestartet: ICS-Abo, Excel-Export & RLP-Schulferien)
- **ICS-Kalenderabo für Outlook, Google & Apple Calendar (`api/calendar.ts`, `shared/ics.ts`, `api/_lib/auth.ts`, `src/components/CalendarExportModal.tsx`):**
  - Neuer Serverless-Endpoint `/api/calendar` (`POST` erzeugt HMAC-signierte Abo-Links für *Alle Teams*, *Einzelnes Team* oder *Eigene Abwesenheiten*; `GET` liefert RFC-5545-konformes `text/calendar` inkl. `X-MICROSOFT-CDO-BUSYSTATUS:OOF`, `TRANSP:OPAQUE/TRANSPARENT` und `webcal://`-Direktlink).
  - Direkter `.ics`-Download funktioniert im Live- und Demo-Modus.
- **Excel- / CSV-Export für HR & Lohnbuchhaltung (`shared/csvExport.ts`, `CalendarExportModal.tsx`, `AdminView.tsx`):**
  - Zwei Exporte: **Jahresübersicht (Kontingente, genommen, beantragt, verbleibend, Krank-/Sonder-/Gleitzeit-/Homeoffice-Tage)** sowie **Abwesenheitsliste (Einzelbuchungen)**.
  - UTF-8 BOM + Semikolon-Trennzeichen + deutsches Zahlen-/Datumsformat für sofortiges Öffnen in Microsoft Excel sowie Schutz gegen CSV-Formel-Injektion (`=`, `+`, `-`, `@`).
  - 1-Klick-Button **`Excel-Export <Jahr>`** direkt in der Mitarbeiter-Übersicht im Admin-Bereich.
- **Schulferien Rheinland-Pfalz im Team-Kalender (`shared/schoolHolidays.ts`, `TeamCalendarView.tsx`):**
  - Offizielle RLP-Schulferien (`2025–2028`), per **`Schulferien`**-Button in der Kalender-Toolbar ein-/ausblendbar (bei `DE-RP` standardmäßig aktiv) mit dezenter `#FBBA00`-Markierung, Tooltip und Legende.
- **Tests & Qualitätssicherung:** Neue Testsuite `tests/phase3.test.ts` (+7 Tests → **31/31 Vitest-Tests** bestanden), `npm run typecheck` und `npm run build` ohne Fehler.

### `0.3.0` – 2026-12-29 (Phase 2 abgeschlossen)
- **Self-Service-Passwortwechsel (`api/auth.ts`, `src/components/PasswordModal.tsx`, `src/App.tsx`):**
  - Eingeloggte Mitarbeiter können ihr Passwort jederzeit über das Schlüssel-Icon in der Sidebar ändern (`action: 'change_password'`, Validierung mind. 8 Zeichen, unterschiedlich zum aktuellen Passwort, Audit-Log-Eintrag).
  - Hinweis-Banner mit Direkt-Button (**„Passwort jetzt ändern“**), wenn ein Admin den Passwortwechsel beim nächsten Login angefordert hat (`employees.must_change_password`).
- **Admin-Passwort-Reset-Flow (`api/employees.ts`, `src/components/AdminView.tsx`):**
  - Eigene Aktion **`Passwort`** pro Mitarbeiter in der Admin-Tabelle öffnet ein Reset-Modal mit sicherem Einmal-Passwort-Generator (`Dach-XXXX-XXXX`), optionaler Passwortwechsel-Pflicht beim nächsten Login, Kopier-Button und Audit-Log-Protokollierung (ohne Passwörter zu loggen).
  - Setzt gleichzeitig eine eventuell aktive Login-Sperre für den Mitarbeiter zurück.
- **DB-gestütztes Login-Rate-Limiting & Lockout (`shared/authPolicy.ts`, `api/_lib/rateLimit.ts`, `api/_lib/schema.ts`, `api/_lib/bootstrap.ts`, `api/auth.ts`):**
  - Neue Tabelle `auth_rate_limits` (idempotent in `bootstrap.ts` ausgerollt) — schützt auch über Serverless-Cold-Starts hinweg.
  - Sperrt nach **5 Fehlversuchen pro E-Mail** bzw. **15 Fehlversuchen pro IP** innerhalb von 15 Minuten für 15 Minuten (`HTTP 429 Too Many Requests` + `Retry-After`-Header). Erfolgreicher Login oder Admin-Reset hebt die E-Mail-Sperre sofort auf.
- **Tests & Qualitätssicherung:** Neue Testsuite `tests/authPolicy.test.ts` (+6 Tests → **24/24 Vitest-Tests** bestanden), `npm run typecheck` und `npm run build` ohne Fehler.

### `0.2.2` – 2026-12-27
- **DACHSER SE Corporate Design – Niederlassung Koblenz (`#003B7A` / `#004B9B` / `#FBBA00` / `#60ACE3`):**
  - **Dunkelblaue Platform-Sidebar (Variante B in Variante A, `src/App.tsx`):** Ersetzt die bisherige Top-Navigation durch eine feste dunkelblaue `#003B7A`-Sidebar (`w-60`) mit `DachserLogo` (`src/components/DachserBrand.tsx`), direktem Link auf `Historie`, kompaktem Mobil-Header + Slide-over-Drawer sowie heller Breadcrumb-Topbar (`Urlaubsplanner / <Ansicht>`) mit gelbem **`+ Abwesenheit eintragen`**-CTA (`#FBBA00`).
  - **Split-Screen-Login (`src/components/LoginView.tsx`):** Zweispaltiges Login im DACHSER-Branding (`#003B7A`→`#004B9B` mit dezenten Routenlinien, Niederlassung Koblenz / `DE-RP`, Teams `Service Ausgang` & `Service Eingang`, `4px`-Abschlusslinie in `#FBBA00`).
  - **Dashboard & Live-Anwesenheit (`src/components/DashboardView.tsx`):** 4 KPI-Karten mit DACHSER-Akzentleisten (`#003B7A`, `#004B9B`, `#FBBA00`, `#60ACE3`), gelb markierte **„Offene Freigaben“** sowie neue Karte **„Anwesenheit heute · Koblenz“** mit Fortschrittsbalken pro Team. Gesteuerter `sectionTab`-State für Direktaufruf der Historie aus der Sidebar.
  - **Kalender, Modale & Admin (`TeamCalendarView.tsx`, `AbsenceModal.tsx`, `AbsenceDetailModal.tsx`, `AdminView.tsx`, `src/lib/format.ts`):** DACHSER-Farbzuordnung (`Urlaub` `#004B9B`, `Homeoffice` `#60ACE3`, `Gleitzeit` `#FBBA00`), gelb gestrichelte Hervorhebung für ausstehende Balken (`#FFFBEB` / `#FBBA00` / `#7A5400`), `#004B9B`-Aktuell-Kreis und `#DDE3EC`-Rahmen.
  - **Offizielles Vektorlogo (`public/dachser-logo.svg`):** CSS-Wortmarke in `DachserBrand.tsx` ersetzt durch das offizielle DACHSER Intelligent Logistics Vektor-SVG (`#FBBA00` / `#1A3682` / `#1C1C1B`, ohne PNG-Schachbrett-Rand) — im Sidebar-Header, Mobil-Header, Login-Screen sowie als Browser-Favicon in `index.html`.
  - **Qualitätssicherung:** `npm run typecheck`, `npm test` (18/18 Vitest-Tests) und `npm run build` bestanden.

### `0.2.1` – 2026-12-27
- **Bearbeiten bei der Genehmigung (Admin):** In **„Offene Freigaben“** (`DashboardView.tsx`) steht neben *Freigeben* und *Ablehnen* jetzt **`Bearbeiten`** bereit. Im Bearbeitungs-Modal kann der Admin Änderungen direkt per **`Speichern`** sichern oder per **`Speichern & freigeben`** in einem Schritt genehmigen (inkl. `Admin-Notiz`).
- **Klickbare Einträge im Team-Kalender (`TeamCalendarView.tsx` + `AbsenceDetailModal.tsx`):** Klick auf einen Abwesenheitsbalken öffnet ein Detail- & Bearbeitungs-Modal (für Kollegen schreibgeschützt, für Admins jederzeit bearbeitbar, für Mitarbeiter bei eigenen ausstehenden/genehmigten Einträgen bearbeitbar).
- **Genehmigungspflicht bei Mitarbeiter-Änderungen (`api/absences.ts`, `src/lib/apiClient.ts`):** Ändert ein Mitarbeiter einen eigenen (auch bereits genehmigten) Eintrag, setzt der Server den Status automatisch auf **`pending` (Ausstehend)** zurück (`decidedBy`/`decidedAt` geleert), sodass er wieder in den **„Offenen Freigaben“** mit **`Geändert`**-Badge erscheint.
- **Historie & Diffs (`shared/types.ts`, `shared/history.ts`, `tests/history.test.ts`):** Neue Aktion `absence_updated` / Event `updated` sowie `diffAbsenceChanges` für lesbare Vorher→Nachher-Diffs (inkl. Status-Rücksetzung `Genehmigt → Ausstehend`). Vitest-Suite auf **18/18** Tests erweitert.

### `0.2.0` – 2026-12-27
- **Live-Datenbank aktiviert (Neon Postgres, Region `fra1`)**: Store `urlaubsplanner-db` (`store_yOGxhuAJ9OuZxDQy`, Free Tier `free_v3`) über Vercel Marketplace provisioniert und direkt mit dem Projekt verbunden (`DATABASE_URL`).
- **Umgebungsvariablen gesetzt**: Zufälliges `JWT_SECRET` (`encrypted`) und `APP_DEFAULT_STATE=DE-RP` für `production`, `preview` und `development` angelegt.
- **Idempotenter DB-Bootstrap (`api/_lib/bootstrap.ts`)**: Erstellt alle 5 Tabellen (`teams`, `employees`, `absences`, `audit_logs`, `team_settings`) synchron zu `api/_lib/schema.ts` beim ersten Zugriff, legt Standard-Team (`Team Rheinland-Pfalz`), RLP-Einstellungen (`DE-RP`), den initialen Admin-Account (`admin@team-rlp.de`) sowie einen System-Audit-Log-Eintrag an — ohne Demo-Abwesenheiten.
- **Live-API-Fixes & Parity**:
  - `teamId` in `toPublicEmployee` von `api/auth.ts` und `api/absences.ts` ergänzt.
  - Team-spezifische Konfliktprüfung in `POST /api/absences` angeglichen.
  - Demo-Team-Fallback in `api/teams.ts` im Postgres-Modus entfernt.
  - `api/health.ts` führt den Bootstrap aus und liefert `dbInitialized: true` (HTTP `503` bei DB-Fehler).
  - `LoginView.tsx` zeigt im Live-Betrieb das Status-Badge **„Live-Datenbank aktiv · Neon Postgres (fra1)“**.
- **End-to-End verifiziert**: `https://urlaubsplanner-two.vercel.app` (`dpl_3BBf5qAdhsUEsvcVGDrw2E5QvuZx`) getestet — `/api/health`, Login-Cookie, `/api/teams`, `/api/employees`, `/api/absences` und `/api/settings` liefern HTTP `200` mit `"mode":"postgres"`.

### `0.1.6` – 2026-12-27
- **Dropdown für „Position“** im Mitarbeiter-Formular (`AdminView.tsx`): Auswahlmöglichkeiten **`Abteilungsleiter/in`**, **`Gruppenleiter/in`** und **`Mitarbeiter/in`** (bisherige abweichende Werte bleiben beim Bearbeiten als `(aktuell)` erhalten). Demo-Seed-Positionen in `api/_lib/seedData.ts` entsprechend vereinheitlicht.

### `0.1.5` – 2026-12-27
- **Dropdown unter „Organisations- / Anzeigename“** in `AdminView.tsx`: listet alle Teams zur Auswahl, bietet **`+ Weiteres Team erstellen…`** mit direktem Inline-Panel (Teamname, Beschreibung, Mindestbesetzung) sowie **`✎ Eigenen Namen eingeben…`** für einen abweichenden Organisationsnamen.

### `0.1.4` – 2026-12-27
- **Multi-Team-Verwaltung für Admins**: Neue Sektion **„Teams verwalten“** in `AdminView.tsx` zum Erstellen, Bearbeiten und Löschen von Teams (inkl. Name, Beschreibung, Team-Farbe, eigener Mindestbesetzung, Checkbox-Zuweisung bestehender Mitarbeiter und **`+ Mitarbeiter`**-Schnellaktion mit vorausgewähltem Team).
- **Neuer Serverless-Endpoint `api/teams.ts`** (insgesamt **6** Routen unter `api/`), Drizzle-Tabelle `teams` + Spalte `employees.team_id`, Demo-Seed mit 2 Teams (`Team Rheinland-Pfalz`, `Betrieb & Service`) sowie automatische `localStorage`-Migration für bestehende Demo-Stände.
- **Team-Integration überall**: Team-Filter & Team-Badges im Admin-Bereich, Team-Kalender (inkl. team-spezifischer Mindestbesetzungs-Zeile), Admin-Freigabe-Warteschlange, Antrag-Modal (team-bezogene Konfliktprüfung) und **`Teams`**-Kategorie in der kompletten Historie (`shared/history.ts`, `tests/history.test.ts` – 17/17 Tests grün).

### `0.1.3` – 2026-12-27
- **Komplette Historie von Anträgen & Änderungen** unter **„Meine Anträge & Abwesenheiten“** ergänzt (`shared/history.ts`, `tests/history.test.ts` – 4 neue Tests, gesamt 16/16 grün).
- Tab **`Anträge`**: Filter nach Status, Jahr und (für Admin) `Nur meine | Alle (Team)`; jede Zeile ist per Klick aufklappbar und zeigt den vollständigen chronologischen Antrags-Verlauf.
- Tab **`Komplette Historie`**: Chronologische Timeline aller Anträge, Freigaben, Ablehnungen, Stornierungen sowie Kontingent-, Mitarbeiter- und Einstellungsänderungen inkl. Kategorie-Filter, Scope-Toggle (Admin) und Freitextsuche.
- Drizzle-Schema um `audit_logs` und `absences.history` erweitert; Demo- & API-Schreibpfade (`absences.ts`, `employees.ts`, `settings.ts`, `apiClient.ts`) protokollieren jede Änderung inklusive Vorher→Nachher-Diffs.

### `0.1.2` – 2026-12-26
- **Responsive Mitarbeiter-Spalte** im Team-Kalender auf schmalen Bildschirmen (`126 px` statt `228 px`, Avatar & Arbeitszeit-Unterzeile ab `sm`).
- **Verschiebbare Mitarbeiterzeilen** pro Benutzer (`localStorage`-Schlüssel `urlaubsplanner_employee_order_v1_<userId>`): Drag & Drop auf Desktop sowie **`Reihenfolge`**-Modus mit `↑`/`↓`-Buttons und „Standard“-Reset für Mobilgeräte & Touchscreens.
- **Klickbare Mitarbeiterinfos bei Überschneidungen** (`ConflictWarningsList.tsx`) in der Admin-Freigabe-Warteschlange und im Antrag-Modal: Chips für betroffene Kollegen/Vertretungen öffnen ein Detail-Modal mit Arbeitszeitmodell, Urlaubskonto, überschneidenden & weiteren Abwesenheiten sowie aufklappbaren Details zur Mindestbesetzung.

### `0.1.1` – 2026-12-26
- Team-Kalender um **Monats- & Jahresansicht** (`Monat | Jahr`) erweitert; Monatsköpfe in der Jahresansicht springen per Klick direkt in die jeweilige Monatsansicht.
- **Transparente Mitarbeiter-Farbe** über die gesamte Kalenderzeile inkl. Akzentkante in der fixierten Namensspalte (`hexToRgba`).
- **Zusammenhängende Abwesenheitsbalken** von Anfang bis Ende ohne weiße Zwischenräume, mit feinen vertikalen Tages-Trennlinien, damit einzelne Tage innerhalb des Zeitraums klar erkennbar bleiben (Feiertage/Wochenenden im Zeitraum abgedunkelt mit `F`/`·`).

### `0.1.0` – 2026-12-26
- `README.md`, `STATUS.md` und `AGENTS.md` auf Deutsch angelegt.
- Vollständige RLP-Feiertags-, Teilzeit-, 0,5-Tage- und Konflikt-Engine (`shared/`) inkl. 12/12 bestandener Vitest-Tests.
- Drizzle-Postgres-Schema (`api/_lib/schema.ts`), Auth-Helpers (`scrypt` + `HttpOnly`-HMAC-Cookie) und 5 Vercel Serverless Endpoints (`/api/*`).
- Responsive React-19/Tailwind-v4-UI (Login, Dashboard/Urlaubskonto, 1-Klick-Freigabe, Team-Kalender, Antrag-Modal, Admin-Bereich) mit automatischem Demo-Modus.
- Erfolgreich auf Vercel deployed: https://urlaubsplanner-two.vercel.app (`fra1`, `prj_6kZW8hyarOzcsHmf4DxIS8uGPqpX`).
