# Design-Dokument: Phase 6 – Verzahnung des Schichtplans (v0.7.0)

- **Projekt:** Urlaubsplanner (DACHSER SE · Niederlassung Koblenz, `DE-RP`)
- **Datum:** 2026-12-31
- **Zielversion:** `0.7.0` (Phase 6)
- **Status:** Entwurf (wartet auf Freigabe)

---

## 1. Ziel & Motivation (Warum)

Der in Phase 5 (`v0.6.0`) eingeführte Schichtplan funktioniert fachlich eigenständig, ist aber noch nicht mit den bestehenden Komfortfunktionen der App verzahnt. Im Alltag in Koblenz bedeutet das aktuell:
- Schichttausche lösen keine E-Mail-Benachrichtigungen aus und sind auf dem Dashboard nicht direkt freigebbar.
- Mitarbeiter können ihre Schichten noch nicht in Outlook / Google / Apple Calendar abonnieren.
- Schichtpläne lassen sich zwar drucken, aber noch nicht direkt als Excel/CSV exportieren.
- Im Historie-Filter auf dem Dashboard fehlt die Kategorie `Schichtplan`.

Mit Phase 6 wird der Schichtplan nahtlos in E-Mail-Benachrichtigungen, ICS-Kalenderabo, Excel/CSV-Export und Dashboard integriert – ohne neue Vercel-API-Routen anzulegen (das Limit von 9/12 Routen bleibt erhalten).

---

## 2. Ziele, Nicht-Ziele & Anti-Ziele

### Ziele
1. **E-Mail-Benachrichtigungen bei Schichttausch** (2-stufig mit geringem Mail-Aufkommen): Kollege erhält Mail bei neuer Anfrage; Admins erhalten erst nach Kollegen-Zustimmung eine Freigabe-Mail; bei Entscheidung (Freigabe oder Ablehnung) erhalten beide Beteiligten eine Ergebnis-Mail. Gesteuert über einen eigenen 4. Admin-Schalter (`notify_shift_swap`, Standard aktiv).
2. **Optional zuschaltbare Schichten im bestehenden ICS-Kalenderabo**: Checkbox im bestehenden **Abo & Export**-Modal fügt zeitgenaue `Europe/Berlin`-Termine mit Outlook-Status **„Frei“** (`TRANSPARENT`) hinzu; durch Urlaub, Krankheit oder Feiertage überlagerte Schichten werden automatisch ausgeblendet.
3. **Excel-/CSV-Export für Schichten**:
   - Direkter **`Excel-Export`**-Button in der Schichtplan-Toolbar für den aktuell sichtbaren Zeitraum (Monat oder KW) als **Matrix** (Backoffice oben fixiert, darunter Standard-Schichten, inkl. Abwesenheiten, Netto-Stunden-Summe und Matrix-Fußzeile).
   - Zusätzlicher **Einzelzeilen-Export** (`Schichtliste <Jahr>`) im bestehenden **Abo & Export**-Modal für HR/Auswertungen.
4. **Dashboard-Direktfreigabe & Historie-Filter**:
   - Admins können offene Schichttausche direkt auf dem Dashboard freigeben/ablehnen (auch schon vor Kollegen-Zustimmung bei mündlicher Absprache).
   - Mitarbeiter sehen eingehende Schichttausch-Anfragen direkt auf dem Dashboard mit 1-Klick-Zustimmung/-Ablehnung.
   - Fehlende Kategorie **`Schichtplan`** im Historie-Dropdown auf dem Dashboard ergänzen.

### Nicht-Ziele
- Kein separater Serverless-Endpoint für Schicht-Kalender (`/api/shift-calendar.ts`).
- Keine E-Mails bei regulärer Monats-Rotation oder manuellen Plan-Bearbeitungen durch Admins (nur bei Schichttausch).
- Keine Änderungen an Urlaubskonto-Berechnung, RLP-Feiertagen oder bestehenden Sperr-/Überlagerungsregeln.

### Anti-Ziele (wann es trotz funktionierender Technik fehlgeschlagen wäre)
- Bestehende Outlook-Kalenderabos (ohne `includeShifts`) dürfen nicht brechen oder ungefragt plötzlich Schichten enthalten.
- Sommer-/Winterzeit (`Europe/Berlin`) darf Schichtzeiten in Outlook/Google/Apple niemals um ±1 Stunde verschieben.
- Schicht-Termine dürfen den Outlook-Kalender nicht als „Beschäftigt“ für Meetings sperren.
- Ein fehlender oder ausgefallener Mail-Provider darf niemals Schichttausch-Anfragen oder Freigaben blockieren (fail-safe wie in `api/absences.ts`).
- CSV-Exporte dürfen keine Excel-Formel-Injektion zulassen (`escapeCsvCell`).

---

## 3. Rahmenbedingungen & Architektur-Grenzen

- **Vercel Hobby-Plan:** Maximal 12 Routen unter `api/`. Aktuell **9/12** → **0 neue Routendateien** unter `api/`.
- **ESM (`NodeNext`):** Alle relativen Imports in `api/` und `shared/` mit `.js`-Endung.
- **UTC-ISO-Datum (`YYYY-MM-DD`):** Keine lokale TZ-Drift bei Datumsarithmetik (`shared/holidays.ts`, `shared/shifts.ts`).
- **Demo-Modus-Parität:** Alle neuen Einstellungen (`notifyShiftSwap`), Dashboard-Aktionen, CSV-Downloads und der `.ics`-Direktdownload müssen im Demo-Modus (`localStorage`) vollständig funktionieren inkl. Migration bestehender Demo-Stände.
- **Sprache:** UI, E-Mails, CSV/ICS-Texte und `STATUS.md` auf Deutsch; Code-Bezeichner auf Englisch.
- **Qualitäts-Gates:** `npm run typecheck`, `npm test`, `npm run build` (alle Exit-Code 0) mit frischem Nachweis (`verification-before-completion`).

---

## 4. Bewertete Ansätze & Entscheidung

| Ansatz | Beschreibung | Trade-offs | Entscheidung |
| :--- | :--- | :--- | :---: |
| **Ansatz A** | Direkt-Erweiterung der bestehenden Module (`api/calendar.ts`, `api/shift-swaps.ts`, `api/settings.ts`, `shared/ics.ts`, `shared/csvExport.ts`, `shared/mailTemplates.ts`, `DashboardView.tsx`, `CalendarExportModal.tsx`, `ShiftPlanView.tsx`) inkl. eigener Spalte `notify_shift_swap` | **0 neue API-Routen** (9/12), eine zentrale Anlaufstelle für Abo & Export, volle Abwärtskompatibilität, getrennt schaltbare Schichttausch-Mails; minimaler Zusatz-Query in `/api/calendar` nur wenn `includeShifts=1` | **Gewählt** |
| **Ansatz B** | Separater Endpoint `api/shift-calendar.ts` + separates `ShiftExportModal.tsx` | Dateiseitig getrennter, aber belegt Route 10/12, verteilt Exporte auf zwei Stellen und widerspricht der optionalen Zuschaltung im bestehenden Abo | Verworfen |
| **Ansatz C** | Wie Ansatz A, aber ohne `notify_shift_swap`-Spalte (gekoppelt an Urlaubs-Schalter) | Keine DB-Migration, aber Schichttausch-Mails lassen sich im Admin-Bereich nicht getrennt abschalten | Verworfen |

---

## 5. Fachliches & Technisches Design

### 5.1 E-Mail-Benachrichtigungen bei Schichttausch

#### Konfiguration & Datenbank
- Neue Spalte in `team_settings`: `notify_shift_swap boolean NOT NULL DEFAULT true`
  - `api/_lib/schema.ts`: `notifyShiftSwap: boolean('notify_shift_swap').notNull().default(true)`
  - `api/_lib/bootstrap.ts`: Spalte in `CREATE TABLE IF NOT EXISTS team_settings` **und** idempotentes `ALTER TABLE team_settings ADD COLUMN IF NOT EXISTS notify_shift_swap boolean NOT NULL DEFAULT true`
  - `shared/types.ts`: `notifyShiftSwap?: boolean` in `TeamSettings`
  - `api/_lib/seedData.ts`: `notifyShiftSwap: true` in `DEMO_SETTINGS`
  - `api/settings.ts` & `src/lib/apiClient.ts`: Persistieren, zurückgeben und Änderung im Audit-Log (`Mail bei Schichttausch: Aktiv/Aus`) protokollieren.
  - `src/components/AdminView.tsx`: 4. Checkbox in der Karte „E-Mail-Benachrichtigungen“: *„Schichttausch-Anfragen (an Kollege), Zustimmungen (an Admins) & Freigaben“*.

#### Versand-Matrix (`api/shift-swaps.ts`, nur wenn `settings.notifyShiftSwap !== false`)
Alle Mails werden fail-safe über `sendNotificationEmail` versendet (Fehler werden geloggt, brechen aber niemals den HTTP-Request ab).

| Aktion in `api/shift-swaps.ts` | Empfänger | Template in `shared/mailTemplates.ts` | Inhalt |
| :--- | :--- | :--- | :--- |
| `POST` (Mitarbeiter A fragt Kollege B an) | **Kollege B** (`targetEmp.email`) | `buildShiftSwapColleagueRequestEmail` | Wer anfragt, Datum & Schicht von A, Datum & Schicht von B, optionale Notiz, CTA „Im Urlaubsplanner antworten“ |
| `PATCH` `colleague_approve` (B stimmt zu) | **Zuständige Admins** (Team-Admins der beteiligten Teams, Fallback alle aktiven Admins, ohne doppelte Adressen) | `buildShiftSwapAdminApprovalEmail` | Namen A & B, beide Daten & Schichten, Badge „Kollege zugestimmt – Freigabe erforderlich“, optionale Notiz |
| `PATCH` `colleague_reject` (B lehnt ab) | **Antragsteller A** (`requesterEmp.email`) | `buildShiftSwapDecisionEmail` (`approved: false`, `decidedByRole: 'colleague'`) | Wer abgelehnt hat (Kollege B), betroffene Schichten |
| `PATCH` `admin_approve` (Admin gibt frei – mit oder ohne Kollegen-Zustimmung) | **Beide (A & B)** (deduplizierte E-Mail-Liste) | `buildShiftSwapDecisionEmail` (`approved: true`, `decidedByRole: 'admin'`) | Übersicht der **neuen** getauschten Schichten für A und B (Snapshots vor dem Tausch sichern!), Hinweis ob direkt oder nach Kollegen-Zustimmung freigegeben, optionale `adminNote` |
| `PATCH` `admin_reject` (Admin lehnt ab) | **Beide (A & B)** | `buildShiftSwapDecisionEmail` (`approved: false`, `decidedByRole: 'admin'`) | Abgelehnter Tausch inkl. optionaler `adminNote` |
| `PATCH` `cancel` (A storniert) | *Keine E-Mail* | – | Analog zur Abwesenheits-Stornierung |

Schichtbeschreibung in E-Mails:
- Vorlage: `${template.name} (${template.shortCode}) · ${template.startTime}–${template.endTime} Uhr`
- Individuell: `${assignment.customLabel || 'Individuell'} (IND) · ${assignment.customStartTime}–${assignment.customEndTime} Uhr`

#### Schichttausch-Semantik & Bugfix der Sperrprüfung (`v0.6.0`-Korrektur)
- Standardfall ist der Tausch am **selben Kalendertag** (`targetDate` im UI auf `requesterDate` vorbelegt).
- Ein Tausch über **unterschiedliche Tage** (`requesterDate !== targetDate`) bleibt weiterhin zulässig; dabei behält **jeder Mitarbeiter seinen eigenen Tag** und es werden ausschließlich die Schichtdefinitionen (`templateId`, `custom*`, `note`) getauscht (A bleibt an `requesterDate` mit B's Schicht, B bleibt an `targetDate` mit A's Schicht).
- **Bugfix:** Die im `v0.6.0`-Code verdrehte Sperrprüfung in `api/shift-swaps.ts` (`admin_approve`) und `src/lib/apiClient.ts` (Demo-Modus) wird korrigiert, sodass konsequent die eigenen Tage geprüft werden: `getShiftDayBlockInfo(swap.requesterDate, swap.requesterId, ...)` und `getShiftDayBlockInfo(swap.targetDate, swap.targetEmployeeId, ...)`. Zusätzlich prüft auch `POST /api/shift-swaps` (und Demo `createShiftSwapRequest`), dass keiner der beiden Tage bereits hart gesperrt ist.
- **E-Mail-Darstellung bei `admin_approve`:** Zeigt für beide Mitarbeiter eindeutig den jeweiligen eigenen Tag mit `Alt → Neu` (z. B. *„<A> am <requesterDate>: Früh (F) → Spät (S)“* und *„<B> am <targetDate>: Spät (S) → Früh (F)“*).
- **Admin-Empfänger bei teamübergreifendem Tausch *(technische Entscheidung)*:** `getAdminEmails(allEmployees, teamId)` wird pro beteiligtem Team (`requesterEmp.teamId` und `targetEmp.teamId`) aufgerufen und dedupliziert vereinigt. Hat eines der beiden Teams keinen lokalen Team-Admin, greift für dieses Team der Fallback auf alle aktiven Admins, sodass kein Team ohne zuständigen Admin übersehen wird.

### 5.2 Optional zuschaltbare Schichten im ICS-Kalenderabo

#### API-Vertrag (`api/calendar.ts` & `src/lib/apiClient.ts`)
- `POST /api/calendar`: akzeptiert optional `includeShifts?: boolean`. Wenn `true`, hängt es `includeShifts=1` an `feedUrl` und `webcalUrl` an.
- **Abwärtskompatible v1/v2-Token-Signatur *(technische Entscheidung)*:**
  - Bestehende v1-Tokens (`ics:v1:${scope}:${targetId}`) bleiben für reine Abwesenheits-Feeds (`includeShifts=false`) unverändert gültig → **100 % Abwärtskompatibilität** für bestehende Outlook-Abos.
  - Wird `includeShifts=1` angefordert, verlangt `/api/calendar` entweder eine aktive Login-Session **oder** einen signierten v2-Token (`ics:v2:${scope}:${targetId}:shifts`), den `POST /api/calendar` bei `includeShifts: true` automatisch erzeugt. Dadurch kann niemand einen bestehenden Abwesenheits-Link durch bloßes Anhängen von `&includeShifts=1` um Schichtnotizen/`[HO]`-Daten erweitern.
- `GET /api/calendar`: liest `includeShifts = req.query.includeShifts === '1' || req.query.includeShifts === 'true'`.
  - Bei `includeShifts === false` (Default): identisches Verhalten wie heute, keine zusätzlichen DB-Queries.
  - Bei `includeShifts === true`: lädt zusätzlich `shift_templates` und `shift_assignments` (bzw. `DEMO_SHIFT_TEMPLATES` / `DEMO_SHIFT_ASSIGNMENTS`) sowie `defaultState` aus `team_settings` und übergibt sie an `buildIcsCalendar`.

#### RFC-5545-Generierung (`shared/ics.ts`)
- `BuildIcsCalendarOptions` erhält ein optionales Feld:
  ```ts
  shifts?: {
    assignments: ShiftAssignment[];
    templates: ShiftTemplate[];
    allAbsences: Absence[]; // zur Prüfung harter Sperren / Überlagerung
    settings: Pick<TeamSettings, 'defaultState'>;
  };
  ```
- **Aktive-Schicht-Filter:** Für jede `ShiftAssignment` eines im Scope liegenden Mitarbeiters wird `resolveEffectiveShift(...)` ausgewertet. **Nur `effective.status === 'active'`** wird als `VEVENT` ausgegeben (durch Urlaub, Krankheit, Sonderurlaub, Gleitzeit oder Feiertag überlagerte Schichten erscheinen **nicht** im Kalender).
- **Zeitzonen-Sicherheit (`Europe/Berlin`):** Sobald mindestens 1 aktives Schicht-Event ausgegeben wird, wird genau ein `BEGIN:VTIMEZONE`-Block für `TZID:Europe/Berlin` (CET `+0100` / CEST `+0200` nach EU-Regel: letzter Sonntag im März 02:00 / letzter Sonntag im Oktober 03:00) direkt nach dem `VCALENDAR`-Header eingefügt.
- **Event-Format pro Schicht:**
  - `UID:shift-${assignment.id}@urlaubsplanner.dachser-koblenz`
  - `DTSTART;TZID=Europe/Berlin:YYYYMMDDTHHMM00`
  - `DTEND;TZID=Europe/Berlin:YYYYMMDDTHHMM00` (bei `endTime <= startTime` über Mitternacht wird das Enddatum auf `addOneDayIso(date)` gesetzt)
  - `SUMMARY`: `Schicht ${effective.shortCode}: ${empName}${effective.blockInfo.isRemote ? ' [HO]' : ''}`
  - `DESCRIPTION`: Mitarbeiter, Schicht (`${effective.label} (${effective.shortCode})`), Uhrzeit (`${startTime}–${endTime} Uhr`), Pause (`${breakMinutes} Min.`), Netto (`formatNetHours(netMinutes)`), optional Team, optional `Homeoffice: Ja`, optional Notiz.
  - `CATEGORIES:Schichtplan`
  - `STATUS:CONFIRMED`
  - `TRANSP:TRANSPARENT`
  - `X-MICROSOFT-CDO-BUSYSTATUS:FREE` (Meetings bleiben in Outlook normal buchbar).

#### UI-Anbindung (`CalendarExportModal.tsx`, `TeamCalendarView.tsx`, `ShiftPlanView.tsx`, `App.tsx`)
- `CalendarExportModal` erhält zusätzlich `shifts: ShiftPlanData` sowie optional `initialIncludeShifts?: boolean` und `initialScope?: 'employee' | 'team' | 'all'`.
- Im ICS-Tab erscheint eine Checkbox **„Geplante Schichten mit ausliefern (Zeitfenster, Outlook-Status: Frei)“**:
  - Beim Wechseln auf Scope **`employee`** standardmäßig aktiviert (sofern vom Nutzer nicht explizit umgeschaltet), bei `team`/`all` standardmäßig deaktiviert – jederzeit frei per Klick umstellbar.
  - Sowohl die Live-Abo-URL (`requestCalendarSubscription`) als auch der direkte `.ics`-Datei-Download nutzen den Zustand der Checkbox.
- In `ShiftPlanView.tsx` wird ein kompakter Button **`ICS-Abo`** ergänzt, der dasselbe `CalendarExportModal` direkt mit `initialScope="employee"` und `initialIncludeShifts={true}` öffnet (wiederverwendbar ohne doppelte Logik).

### 5.3 Excel-/CSV-Export für Schichten

#### Reine Export-Funktionen (`shared/csvExport.ts`)
Beide Exporte verwenden denselben UTF-8-BOM- + Semikolon- + `escapeCsvCell`-Generator (Formelschutz gegen `=`, `+`, `-`, `@`).

1. **`buildShiftPlanMatrixCsv`** (für den aktuell sichtbaren Zeitraum in `ShiftPlanView.tsx`, Monat oder KW):
   - Mitarbeiter-Reihenfolge über `partitionEmployeesForShiftPlan`: erst **Backoffice**, dann **Standard**.
   - Spalten: `Bereich`, `Mitarbeiter`, `Team`, `Gruppe`, dann für jeden Tag in `dates` eine Spalte `WW TT.MM.` (z. B. `Mo 04.01.`), danach `Aktive Schichten`, `Netto-Stunden`.
   - Zellinhalt (über `resolveEffectiveShift`):
     - Feiertag: `Feiertag`
     - Genehmigte blockierende Abwesenheit: `${label}` (bei überlagerter Schicht: `${label} (geplant: ${shortCode})`)
     - Aktive Schicht: `${shortCode} (${startTime}-${endTime})${isRemote ? ' [HO]' : ''}`
     - Leer: `""`
   - Am Ende: eine Leerzeile, dann für jede Matrix-Schichtzeile aus `aggregateShiftCountsByDay` (strikte Reihenfolge `BO1`, `BO2`, `F`, `FF`, `S`, `M`, ggf. `IND`) eine Summenzeile mit aktiver Anzahl pro Tag bzw. `0 (!)` bei `isWarningZero === true`.

2. **`buildShiftAssignmentsCsv`** (für HR / Einzelauswertung im `CalendarExportModal.tsx`, gefiltert nach Jahr & Team):
   - Spalten: `Datum`, `Wochentag`, `KW`, `Mitarbeiter`, `E-Mail`, `Team`, `Schicht`, `Kürzel`, `Start`, `Ende`, `Pause (Min.)`, `Netto (Std.)`, `Homeoffice`, `Status`, `Quelle`, `Notiz`.
   - Alle Schicht-Einträge des gewählten Jahres & Teams, sortiert nach `date`, dann `Mitarbeiter`.
   - `Status`: `Aktiv` (Netto-Stunden regulär) oder `Überlagert (${blockInfo.label})` (Netto-Stunden `0`).
   - `Quelle`: `Rotation`, `Manuell` oder `Tausch`.

#### UI-Anbindung
- `ShiftPlanView.tsx`: Direkter **`Excel-Export`**-Button in der Toolbar lädt `schichtplan-<jahr>-<monat|kw>.csv` herunter.
- `CalendarExportModal.tsx` (Tab `Excel / CSV`): 3. Export-Button **`Schichtliste <Jahr> (Einzelbuchungen)`** neben Jahresübersicht und Abwesenheitsliste.

### 5.4 Dashboard-Direktfreigabe & Historie-Filter

- `DashboardView.tsx` erhält zusätzlich `onRespondShiftSwap: (id: string, action: 'colleague_approve' | 'colleague_reject' | 'cancel' | 'admin_approve' | 'admin_reject') => Promise<void>`.
- **Mitarbeiter-Aktionskarte (alle Rollen):** Wenn mindestens eine Tausch-Anfrage mit `targetEmployeeId === currentUser.id && status === 'pending_colleague'` existiert, erscheint direkt unter `MyWeekShiftsCard` eine kompakte gelb-akzentuierte Karte **„Offene Schichttausch-Anfragen an mich (<N>)“** mit Datum/Schicht beider Seiten, Notiz und 1-Klick-Buttons **`Zustimmen`** / **`Ablehnen`**.
- **Admin-Direktfreigabe:** In der bestehenden Admin-Freigabe-Sektion (oder direkt als zweite, klar beschriftete Karte **„Offene Schichttausch-Freigaben (<N>)“** direkt unter den Abwesenheits-Freigaben – nur sichtbar wenn mindestens 1 offener Tausch vorliegt) erscheinen alle Tausche mit `status === 'pending_colleague' || status === 'colleague_approved'`:
  - Status-Badge: **`Kollege zugestimmt`** vs. **`Wartet auf Kollege`**.
  - 1-Klick-Buttons **`Freigeben & tauschen`** (bzw. **`Direkt freigeben`**) und **`Ablehnen`** inkl. Inline-Fehlermeldung (z. B. wenn zwischenzeitlich ein Urlaub/Kranktag den Tausch sperrt).
- **Sidebar-Badge (`App.tsx`):** Für Admins zeigt das Badge an **`Übersicht`** weiterhin offene Abwesenheiten + offene Schichttausche (`pendingCount + openSwapCount`), damit nichts übersehen wird; **`Schichtplan`** zeigt weiterhin `openSwapCount`.
- **Historie-Filter (`DashboardView.tsx`):**
  - Ergänzt `<option value="shift">Schichtplan</option>` im Kategorie-Dropdown.
  - Verwendet `CalendarClock` als `CategoryIcon` für `entry.category === 'shift'`.

---

## 6. Bewusst dem Umsetzer überlassen

- Exaktes Styling/Abstände im DACHSER-Corporate-Design (`#003B7A`, `#004B9B`, `#FBBA00`, `#DDE3EC`).
- Ob der Admin-E-Mail-Helper (`getAdminEmails`) in ein gemeinsames `api/_lib/`-Modul ausgelagert oder in `api/shift-swaps.ts` analog `api/absences.ts` genutzt wird.
- Aufteilung der neuen Unit-Tests (eigene `tests/phase6.test.ts` oder Ergänzung in `tests/phase3.test.ts` & `tests/mailTemplates.test.ts`) – Hauptsache alle neuen Kernpfade (ICS-`VTIMEZONE` & Überlagerung, v1/v2-Token-Prüfung für `includeShifts`, CSV-Matrix & Einzelzeilen inkl. Formelschutz, alle 3 Schichttausch-Mail-Templates sowie der korrigierte Sperr-Check bei `requesterDate !== targetDate`) sind automatisiert abgedeckt.
