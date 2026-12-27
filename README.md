# Urlaubsplanner (Team & RLP)

Schlanker Team- und Mitarbeiter-Urlaubsplanner mit Fokus auf **Rheinland-Pfalz (`DE-RP`)**, automatischer Feiertags- und Teilzeit-Berechnung sowie 1-Klick-Freigabe durch den Admin – gehostet auf **Vercel** mit **Neon Postgres** (Drizzle ORM).

> **Demo-Modus:** Solange keine `DATABASE_URL` hinterlegt ist, startet die App automatisch in einem transparenten Demo-Modus mit realistischen RLP-Beispieldaten und lokaler Browser-Persistenz (`localStorage`). So kann jede Funktion direkt ohne externe Datenbank getestet werden.

---

## Features

- **2 Rollen:**
  - **Mitarbeiter (`employee`):** eigenes Urlaubskonto einsehen, Abwesenheiten beantragen, eigene ausstehende Anträge stornieren, Team-Kalender ansehen.
  - **Admin (`admin`):** alle Funktionen plus Mitarbeiter-/Kontingent-/Teilzeitpflege, Team-Einstellungen, direktes Eintragen von Abwesenheiten (z. B. Krankheit) und **1-Klick-Freigabe / Ablehnung**.
- **Rheinland-Pfalz (`DE-RP`) im Mittelpunkt:** alle 11 gesetzlichen RLP-Feiertage inklusive *Fronleichnam* und *Allerheiligen* (weitere deutsche Bundesländer optional umschaltbar).
- **Exakte Urlaubstage-Berechnung:**
  - Individuelle Arbeitstage pro Mitarbeiter (Vollzeit Mo–Fr oder Teilzeit, z. B. Mo–Mi).
  - Halbe Urlaubstage (`0,5`).
  - **24.12. (Heiligabend)** und **31.12. (Silvester)** konfigurierbar als je `0,5` Urlaubstage (sofern regulärer Arbeitstag).
  - Resturlaub aus dem Vorjahr (`carryoverDays`) wird getrennt erfasst.
- **5 Abwesenheitsarten:** Erholungsurlaub, Krankheit, Sonderurlaub, Gleitzeit / Überstundenabbau und Homeoffice.
- **Team-Kalender / Timeline:** Monatsansicht mit Tages-Anwesenheitszähler, Feiertags-Markierung, Vertretungsanzeige und **Soft-Warnings** bei Überschneidungen, abwesender Vertretung oder Unterschreitung der Mindestbesetzung (Admin kann bewusst übersteuern).

---

## Fachliche Berechnungslogik

### Gesetzliche Feiertage Rheinland-Pfalz (`DE-RP`)

| Feiertag | Datum / Regel | Bundesland-spezifisch |
| :--- | :--- | :--- |
| Neujahr | 01.01. | Nein |
| Karfreitag | Ostersonntag − 2 Tage | Nein |
| Ostermontag | Ostersonntag + 1 Tag | Nein |
| Tag der Arbeit | 01.05. | Nein |
| Christi Himmelfahrt | Ostersonntag + 39 Tage | Nein |
| Pfingstmontag | Ostersonntag + 50 Tage | Nein |
| **Fronleichnam** | Ostersonntag + 60 Tage | **Ja (u. a. RLP)** |
| Tag der Deutschen Einheit | 03.10. | Nein |
| **Allerheiligen** | 01.11. | **Ja (u. a. RLP)** |
| 1. Weihnachtsfeiertag | 25.12. | Nein |
| 2. Weihnachtsfeiertag | 26.12. | Nein |

### Abzugsregeln nach Abwesenheitsart

| Abwesenheitsart | Code | Abzug vom Urlaubskonto |
| :--- | :--- | :--- |
| Erholungsurlaub | `vacation` | **Ja** (Netto-Arbeitstage abzgl. Feiertage/Wochenende) |
| Krankheit | `sick` | Nein (`0` Tage) |
| Sonderurlaub | `special` | Nein (`0` Tage) |
| Gleitzeit / Überstundenabbau | `flextime` | Nein (`0` Tage) |
| Homeoffice | `remote` | Nein (`0` Tage) |

---

## Tech-Stack

- **Frontend:** React 19, Vite 6, TypeScript (`strict`), Tailwind CSS v4, Lucide Icons
- **Domain-Logik:** Reines TypeScript in `shared/` (identisch in Frontend, API & Unit-Tests nutzbar)
- **Backend / API:** Vercel Serverless Functions (`/api/*`, Region Frankfurt `fra1`)
- **Datenbank:** Neon Postgres (`@neondatabase/serverless`) + Drizzle ORM
- **Authentifizierung:** Schlankes, eigenes Login mit `crypto.scrypt` Passwort-Hash & HMAC-signiertem `HttpOnly`-Session-Cookie (ohne externen Auth-Anbieter)
- **Tests:** Vitest (`tests/`)

---

## Projektstruktur

```text
urlaubsplanner/
├── README.md              # Projektüberblick, Regeln, Setup & Deployment
├── STATUS.md              # Lebendes Statusboard, ADRs, Roadmap & Changelog
├── AGENTS.md              # Verbindliche Leitplanken für KI-Agenten
├── vercel.json            # SPA-Rewrites (schließt /api/* aus)
├── drizzle.config.ts      # Drizzle-Kit-Konfiguration für Neon Postgres
├── shared/
│   ├── types.ts           # Gemeinsame Datenmodelle & Enums
│   └── holidays.ts        # RLP-Feiertage, Tages-, Konten- & Konfliktrechner
├── api/
│   ├── health.ts          # Status & Modus (postgres | demo)
│   ├── auth.ts            # Login, Logout, aktuelle Session
│   ├── employees.ts       # Mitarbeiter- & Kontingentverwaltung (Admin)
│   ├── absences.ts        # Anträge, Freigaben, Ablehnungen, Stornierung
│   ├── settings.ts        # Team- & Feiertags-Einstellungen
│   └── _lib/
│       ├── db.ts          # Lazy Neon-Verbindung
│       ├── schema.ts      # Drizzle-Tabellen
│       ├── auth.ts        # scrypt + HMAC-Cookie-Helpers
│       └── seedData.ts    # RLP-Beispieldaten für Demo-Modus
├── src/
│   ├── main.tsx
│   ├── index.css
│   ├── App.tsx            # Navigation, Demo-Banner & Ansichts-Steuerung
│   ├── lib/
│   │   ├── apiClient.ts   # Live-API + Demo-Modus (localStorage)
│   │   └── format.ts      # Deutsche Datums-, Label- & Farb-Hilfsfunktionen
│   └── components/
│       ├── LoginView.tsx
│       ├── DashboardView.tsx
│       ├── TeamCalendarView.tsx
│       ├── AbsenceModal.tsx
│       └── AdminView.tsx
└── tests/
    └── holidays.test.ts   # Vitest-Suite für RLP-Feiertage & Berechnungen
```

---

## Lokale Einrichtung

```bash
npm install
cp .env.example .env.local
```

### Wichtige Kommandos

| Kommando | Zweck |
| :--- | :--- |
| `npm run dev` | Startet den lokalen Vite-Entwicklungsserver |
| `npm run typecheck` | TypeScript-Prüfung (`tsconfig.app.json` + `tsconfig.api.json`) |
| `npm test` | Führt die Vitest-Unit-Tests aus |
| `npm run build` | Baut das Produktions-Bundle (`tsc -b && vite build`) |
| `npm run db:generate` | Erzeugt Drizzle-Migrationen aus `api/_lib/schema.ts` |
| `npm run db:push` | Überträgt das Schema direkt auf die konfigurierte Neon-DB |

### Umgebungsvariablen (`.env.example`)

- `DATABASE_URL` – Neon-Postgres-Verbindungsstring (leer lassen für Demo-Modus)
- `JWT_SECRET` – Geheimschlüssel (mind. 32 Zeichen) für signierte Session-Cookies
- `APP_DEFAULT_STATE` – Standard-Bundesland (Default: `DE-RP`)

---

## Deployment auf Vercel & Neon-Datenbank verbinden

Das Projekt ist für das Vercel-Team **`randanplan's projects`** (Projektname: `urlaubsplanner`, Region: **Frankfurt `fra1`**) vorkonfiguriert. Die Vercel-eigene SSO-Vorschaltseite ist deaktiviert, sodass der Zugriff direkt über den App-Login gesteuert wird.

### So schaltest du von Demo-Modus auf Live-Postgres um

1. Öffne im Vercel-Dashboard das Projekt **`urlaubsplanner`** → **Storage** → **Connect Store** / **Neon** (die Neon-Integration ist im Team bereits installiert).
2. Verknüpfe die Neon-Datenbank mit den Umgebungen *Production* und *Preview* – Vercel setzt `DATABASE_URL` automatisch.
3. Hinterlege unter **Settings → Environment Variables** ein sicheres `JWT_SECRET` (z. B. `openssl rand -hex 32`).
4. Führe lokal mit derselben `DATABASE_URL` das Schema-Push aus:
   ```bash
   DATABASE_URL="<deine-neon-url>" npm run db:push
   ```
5. Löse ein neues Deployment aus (oder pushe in das verbundene Git-Repo). Danach meldet `/api/health` automatisch `"mode": "postgres"`.

> **Hinweis:** Im ersten Live-Postgres-Schritt sollte direkt ein Admin-Benutzer in der Tabelle `employees` angelegt werden (siehe Roadmap in `STATUS.md`).
