# AGENTS.md – Verbindliches Regelwerk für KI-Agenten

Diese Datei enthält alle verbindlichen Regeln, Architektur-Grenzen und Qualitäts-Gates für KI-Agenten, die an diesem Repository arbeiten.

---

## 1. Verbindlicher Arbeitsablauf

1. **Vor jeder Aufgabe lesen:** `STATUS.md` (aktueller Stand, offene Punkte, Live-URL) und `README.md` (Setup & Fachlogik).
2. **Kleine, fokussierte Änderungen:** Keine ungefragten Refactorings, keine unnötigen neuen Pakete.
3. **Nach jedem abgeschlossenen Arbeitsschritt:** `STATUS.md` aktualisieren:
   - Checklisten-Items in der Roadmap abhaken oder ergänzen.
   - Neue Architektur-Entscheidungen als `ADR-XX` eintragen.
   - Changelog-Eintrag (`Unreleased` oder neue Version) ergänzen.
   - Deployment-Metadaten aktuell halten, sobald sich URL/Projekt-ID ändern.
4. **Sprache:** Benutzeroberfläche, Fehlermeldungen für Endnutzer und Dokumentation (`README.md`, `STATUS.md`, `AGENTS.md`) sind auf **Deutsch** zu halten. Code-Bezeichner (Variablen, Typen, Dateinamen) bleiben auf **Englisch**.

---

## 2. Architektur-Grenzen

```text
src/       → Reines Browser-Frontend (React + Vite + Tailwind). Kein Node-API-Import, keine DB-Treiber.
shared/    → Reine Domain-Logik (TypeScript ohne DOM- oder Node-Abhängigkeiten).
             Darf in src/, api/ und tests/ gleichermaßen importiert werden.
api/       → Vercel Serverless Functions (Standard-Export `export default function handler(req, res)`).
             Hobby-Plan-Limit beachten: maximal 12 Dateien direkt als Route unter api/ (Ziel: <= 6).
api/_lib/  → Server-only Helfer (Drizzle-Schema, Neon-DB, Auth-Crypto, Seed-Daten).
             Dateien mit führendem Unterstrich werden von Vercel nicht als eigene Route gezählt.
tests/     → Vitest-Unit-Tests (Node-Umgebung).
```

### Wichtige Import-Regel (ESM / `NodeNext`)
- Da `"type": "module"` aktiv ist und `tsconfig.api.json` mit `"moduleResolution": "NodeNext"` kompiliert, **müssen** alle relativen Imports innerhalb von `api/` und `shared/` die Endung **`.js`** verwenden (z. B. `import { getGermanHolidays } from '../shared/holidays.js';`).
- Im Frontend (`src/`) dürfen `.ts`/`.tsx`-Endungen oder endungslose Imports genutzt werden (Vite/`bundler`).

---

## 3. Fachliche Invarianten (niemals brechen!)

1. **Datumsarithmetik ausschließlich UTC-ISO (`YYYY-MM-DD`):**
   - Niemals lokale Zeitzonen-Shifts bei `Date`-Vergleichen riskieren (Sommer-/Winterzeit in `Europe/Berlin` darf keinen Tag verschlucken oder verdoppeln!).
2. **Rheinland-Pfalz (`DE-RP`) ist Standard-Bundesland:**
   - Exakt **11 gesetzliche Feiertage** inkl. **Fronleichnam** (Ostersonntag + 60 Tage) und **Allerheiligen** (01.11.).
   - An gesetzlichen Feiertagen und arbeitsfreien Tagen des jeweiligen Mitarbeiters werden **0 Urlaubstage** abgezogen.
3. **Abzug vom Urlaubskonto:**
   - **Nur** `type === 'vacation'` (Erholungsurlaub) reduziert das Urlaubskonto.
   - `sick` (Krankheit), `special` (Sonderurlaub), `flextime` (Gleitzeit) und `remote` (Homeoffice) ziehen **immer `0` Urlaubstage** ab.
4. **Teilzeit & halbe Tage:**
   - `employee.workingDays` bestimmt die individuellen Arbeitstage (`1` = Mo … `7` = So).
   - `halfDayChristmasEve` (24.12.) und `halfDayNewYearsEve` (31.12.) zählen als je `0.5` Tage, **nur** wenn der jeweilige Tag ein regulärer Arbeitstag des Mitarbeiters ist (fällt der 24.12. auf Samstag/Sonntag bei Mo–Fr-Vollzeit → `0` Tage).
   - Halber Urlaubstag (`isHalfDay: true`) halbiert bei Eintagesanträgen auf `0.5`, zieht aber nie mehr ab als der reguläre Tageswert.
5. **Konfliktprüfung als Soft-Warning:**
   - Überschneidungen mit Kollegen, abwesende Vertretung und Unterschreitung von `minPresentEmployees` liefern **Warnungen** – sie blockieren Anträge nicht technisch.
   - Der **Admin** hat die letzte Entscheidungsgewalt und darf Anträge trotz Warnung freigeben.
6. **Rollen-Hoheit:**
   - Mitarbeiter dürfen nur **eigene** Anträge anlegen und **eigene ausstehende (`pending`)** Anträge stornieren.
   - Freigeben, Ablehnen, Mitarbeiter-/Kontingent-Pflege, Team-Einstellungen und das Eintragen für andere Personen sind ausschließlich für **`admin`** erlaubt.

---

## 4. Sicherheit & Vercel-Regeln

- **Keine Secrets im Frontend:** Niemals `DATABASE_URL`, `JWT_SECRET` oder Passwort-Hashes in `VITE_*`-Umgebungsvariablen oder API-Responses ausliefern (`passwordHash` immer vor Rückgabe strippen!).
- **Serverseitige Prüfung:** Jede schreibende API-Route prüft Session-Cookie und Rolle (`admin` vs. `employee`) serverseitig – UI-Ausblendung allein ist kein Schutz.
- **Berechnung serverseitig bestätigen:** Beim Anlegen/Ändern von Abwesenheiten berechnet `/api/absences` `deductedDays` immer neu über `shared/holidays.ts` statt dem Client-Wert blind zu vertrauen.
- **Demo-Modus sauber kapseln:** Mock-/Seed-Daten sind nur im expliziten Demo-Modus (`!process.env.DATABASE_URL`) aktiv. Im `postgres`-Modus niemals stillschweigend auf Mock-Daten zurückfallen!
- **Vercel-Einstellungen:** Team `randanplan's projects`, Projekt `urlaubsplanner`, Serverless-Region **`fra1` (Frankfurt)**, `ssoProtection: null` (Zugriff über App-Login).

---

## 5. Pflicht-Qualitäts-Gates vor jedem Commit & Deploy

Alle drei Befehle müssen mit **Exit-Code 0** durchlaufen:

```bash
npm run typecheck   # TypeScript strict (Frontend + Shared + API)
npm test            # Vitest-Suite (insb. RLP-Feiertage, Teilzeit, 24./31.12., Konflikte)
npm run build       # Produktions-Build (tsc -b && vite build)
```

Bei jeder Änderung an `shared/holidays.ts` oder `shared/types.ts` sind passende Unit-Tests in `tests/holidays.test.ts` zu ergänzen bzw. anzupassen.

---

## 6. Git-, Merge-, Push- & Deployment-Regeln

1. **Branching & Worktrees:**
   - **Kleine Änderungen** (bis ca. 3 Dateien, z. B. Bugfixes, Copy, Doku, kleine UI-Tweaks) dürfen direkt auf `main` erfolgen.
   - **Größere Features, neue Phasen/Module oder Schema-Änderungen** laufen auf einem eigenen Branch (`feat/<kurzname>` bzw. `fix/<kurzname>`), optional isoliert in `.worktrees/<name>`.
2. **Commits, Merge & Aufräumen:**
   - **Conventional Commits auf Englisch** (`feat(scope): …`, `fix(scope): …`, `chore(scope): …`, `docs(scope): …`).
   - **`STATUS.md`-Versionierung:** `0.x.0` für neue Phasen/Features, `0.x.y` für Fixes & Feinschliff.
   - **Autonomie-Grenze:** Lokale Commits und lokale Merges in `main` sind nach bestandenen Qualitäts-Gates (`npm run typecheck`, `npm test`, `npm run build`) erlaubt. **`git push origin main` erfordert immer explizite Nutzer-Freigabe** (löst sofort das Vercel-Production-Deployment aus).
   - **Lineare History:** Integration in `main` per `--ff-only` oder Squash-Merge; lokalen Feature-Branch und Worktree direkt danach entfernen.
3. **Schutzregeln & Git-Konflikte:**
   - **Strikt verboten:** `--force` / `--force-with-lease` auf `main`, `git reset --hard` ohne explizite Freigabe sowie das Committen von `.env*` oder Secrets.
   - Ist `origin/main` vor einem Push voraus: zuerst `git fetch` und sauberer Rebase; bei Konflikten **stoppen und den Nutzer fragen**.
4. **Deployment & Datenbank-Sicherheit:**
   - **Standard-Deploy:** ausschließlich über `git push origin main` (GitHub → Vercel); nach dem Push `/api/health` kurz verifizieren. Manuelles `vercel --prod` nur auf ausdrückliche Nachfrage.
   - **DB-Schema:** Änderungen in `api/_lib/schema.ts` immer **additiv & idempotent** synchron in `api/_lib/bootstrap.ts` nachziehen (kein destruktives `DROP COLUMN` / `DROP TABLE` ohne Freigabe).
   - **Env-Vars & Fehlerfall:** Neue Vercel-Umgebungsvariablen vor dem Push klar benennen; bei fehlgeschlagenem Production-Deploy Logs prüfen und Rollback/Fix vorschlagen statt blind zu überschreiben.

