import { neon } from '@neondatabase/serverless';
import { count, eq } from 'drizzle-orm';
import { DEFAULT_SHIFT_TEMPLATES } from '../../shared/shifts.js';
import { hashPassword } from './auth.js';
import { getDb, isDatabaseConfigured } from './db.js';
import { auditLogs, employees, shiftTemplates, teamSettings, teams } from './schema.js';

let initPromise: Promise<void> | null = null;

async function runBootstrap(): Promise<void> {
  const sql = neon(process.env.DATABASE_URL!);

  await sql`
    CREATE TABLE IF NOT EXISTS teams (
      id text PRIMARY KEY NOT NULL,
      name text NOT NULL,
      description text NOT NULL DEFAULT '',
      color text NOT NULL DEFAULT '#2563eb',
      min_present_employees integer NOT NULL DEFAULT 2,
      created_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS employees (
      id text PRIMARY KEY NOT NULL,
      name text NOT NULL,
      email text NOT NULL UNIQUE,
      password_hash text NOT NULL,
      role text NOT NULL DEFAULT 'employee',
      team_id text NOT NULL DEFAULT 'team-default',
      department text NOT NULL DEFAULT 'Team',
      position text NOT NULL DEFAULT 'Mitarbeiter/in',
      annual_allowance double precision NOT NULL DEFAULT 30,
      carryover_days double precision NOT NULL DEFAULT 0,
      working_days jsonb NOT NULL DEFAULT '[1,2,3,4,5]'::jsonb,
      color text NOT NULL DEFAULT '#2563eb',
      is_active boolean NOT NULL DEFAULT true,
      must_change_password boolean NOT NULL DEFAULT false,
      created_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  await sql`
    ALTER TABLE employees
    ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS absences (
      id text PRIMARY KEY NOT NULL,
      employee_id text NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      type text NOT NULL DEFAULT 'vacation',
      status text NOT NULL DEFAULT 'pending',
      start_date text NOT NULL,
      end_date text NOT NULL,
      is_half_day boolean NOT NULL DEFAULT false,
      deducted_days double precision NOT NULL DEFAULT 0,
      substitute_employee_id text REFERENCES employees(id) ON DELETE SET NULL,
      note text,
      admin_note text,
      decided_by text,
      decided_at timestamp with time zone,
      history jsonb NOT NULL DEFAULT '[]'::jsonb,
      created_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id text PRIMARY KEY NOT NULL,
      category text NOT NULL,
      action text NOT NULL,
      timestamp timestamp with time zone NOT NULL DEFAULT now(),
      actor_id text,
      actor_name text NOT NULL,
      target_employee_id text,
      target_employee_name text,
      absence_id text,
      summary text NOT NULL,
      details jsonb NOT NULL DEFAULT '[]'::jsonb,
      note text
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS team_settings (
      id text PRIMARY KEY NOT NULL,
      team_name text NOT NULL DEFAULT 'Team Rheinland-Pfalz',
      default_state text NOT NULL DEFAULT 'DE-RP',
      min_present_employees integer NOT NULL DEFAULT 3,
      half_day_christmas_eve boolean NOT NULL DEFAULT true,
      half_day_new_years_eve boolean NOT NULL DEFAULT true,
      notify_on_new_request boolean NOT NULL DEFAULT true,
      notify_on_decision boolean NOT NULL DEFAULT true,
      notify_substitute boolean NOT NULL DEFAULT true,
      notify_shift_swap boolean NOT NULL DEFAULT true,
      updated_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  await sql`
    ALTER TABLE team_settings
    ADD COLUMN IF NOT EXISTS notify_on_new_request boolean NOT NULL DEFAULT true
  `;
  await sql`
    ALTER TABLE team_settings
    ADD COLUMN IF NOT EXISTS notify_on_decision boolean NOT NULL DEFAULT true
  `;
  await sql`
    ALTER TABLE team_settings
    ADD COLUMN IF NOT EXISTS notify_substitute boolean NOT NULL DEFAULT true
  `;
  await sql`
    ALTER TABLE team_settings
    ADD COLUMN IF NOT EXISTS notify_shift_swap boolean NOT NULL DEFAULT true
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS auth_rate_limits (
      key text PRIMARY KEY NOT NULL,
      attempts integer NOT NULL DEFAULT 0,
      first_attempt_at timestamp with time zone NOT NULL DEFAULT now(),
      locked_until timestamp with time zone,
      updated_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS shift_templates (
      id text PRIMARY KEY NOT NULL,
      name text NOT NULL,
      short_code text NOT NULL,
      start_time text NOT NULL,
      end_time text NOT NULL,
      break_minutes integer NOT NULL DEFAULT 30,
      color text NOT NULL DEFAULT '#1D4ED8',
      is_backoffice boolean NOT NULL DEFAULT false,
      sort_order integer NOT NULL DEFAULT 10,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamp with time zone NOT NULL DEFAULT now(),
      updated_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS shift_groups (
      id text PRIMARY KEY NOT NULL,
      name text NOT NULL,
      mode text NOT NULL DEFAULT 'fixed',
      primary_template_id text NOT NULL,
      secondary_template_id text,
      anchor_week_start text NOT NULL,
      member_employee_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
      created_at timestamp with time zone NOT NULL DEFAULT now(),
      updated_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS shift_rotations (
      employee_id text PRIMARY KEY NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      template_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
      anchor_week_start text NOT NULL,
      updated_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS shift_assignments (
      id text PRIMARY KEY NOT NULL,
      employee_id text NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      date text NOT NULL,
      template_id text REFERENCES shift_templates(id) ON DELETE SET NULL,
      custom_label text,
      custom_start_time text,
      custom_end_time text,
      custom_break_minutes integer,
      note text,
      source text NOT NULL DEFAULT 'manual',
      updated_by text,
      updated_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS shift_assignments_emp_date_idx
    ON shift_assignments (employee_id, date)
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS shift_swap_requests (
      id text PRIMARY KEY NOT NULL,
      requester_id text NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      target_employee_id text NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      requester_date text NOT NULL,
      target_date text NOT NULL,
      status text NOT NULL DEFAULT 'pending_colleague',
      note text,
      admin_note text,
      colleague_responded_at timestamp with time zone,
      decided_by text,
      decided_at timestamp with time zone,
      created_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  const db = getDb();

  const [{ value: templateCount }] = await db.select({ value: count() }).from(shiftTemplates);
  if (Number(templateCount) === 0) {
    for (const tpl of DEFAULT_SHIFT_TEMPLATES) {
      await db
        .insert(shiftTemplates)
        .values({
          id: tpl.id,
          name: tpl.name,
          shortCode: tpl.shortCode,
          startTime: tpl.startTime,
          endTime: tpl.endTime,
          breakMinutes: tpl.breakMinutes,
          color: tpl.color,
          isBackoffice: tpl.isBackoffice,
          sortOrder: tpl.sortOrder,
          isActive: tpl.isActive,
        })
        .onConflictDoNothing();
    }
  }

  const [{ value: teamCount }] = await db.select({ value: count() }).from(teams);
  if (Number(teamCount) === 0) {
    await db
      .insert(teams)
      .values({
        id: 'team-default',
        name: 'Team Rheinland-Pfalz',
        description: 'Standard-Team',
        color: '#2563eb',
        minPresentEmployees: 2,
      })
      .onConflictDoNothing();
  }

  const [existingSettings] = await db
    .select({ id: teamSettings.id })
    .from(teamSettings)
    .where(eq(teamSettings.id, 'default'))
    .limit(1);

  if (!existingSettings) {
    await db
      .insert(teamSettings)
      .values({
        id: 'default',
        teamName: 'Team Rheinland-Pfalz',
        defaultState: 'DE-RP',
        minPresentEmployees: 2,
        halfDayChristmasEve: true,
        halfDayNewYearsEve: true,
      })
      .onConflictDoNothing();
  }

  const [{ value: employeeCount }] = await db.select({ value: count() }).from(employees);
  if (Number(employeeCount) === 0) {
    const initialPassword = process.env.INITIAL_ADMIN_PASSWORD?.trim() || 'UrlaubRLP2026!';
    const [insertedAdmin] = await db
      .insert(employees)
      .values({
        id: 'emp-admin-1',
        name: 'Administrator',
        email: 'admin@team-rlp.de',
        passwordHash: hashPassword(initialPassword),
        role: 'admin',
        teamId: 'team-default',
        department: 'Leitung',
        position: 'Abteilungsleiter/in',
        annualAllowance: 30,
        carryoverDays: 0,
        workingDays: [1, 2, 3, 4, 5],
        color: '#2563eb',
        isActive: true,
      })
      .onConflictDoNothing()
      .returning({ id: employees.id });

    if (insertedAdmin) {
      await db
        .insert(auditLogs)
        .values({
          id: 'audit-bootstrap-init',
          category: 'settings',
          action: 'settings_updated',
          timestamp: new Date(),
          actorId: 'emp-admin-1',
          actorName: 'System',
          targetEmployeeId: null,
          targetEmployeeName: null,
          absenceId: null,
          summary: 'Live-Datenbank (Neon Postgres) initialisiert',
          details: [
            'Bundesland: Rheinland-Pfalz (DE-RP)',
            'Initialer Admin-Account erstellt',
          ],
          note: null,
        })
        .onConflictDoNothing();
    }
  }
}

export async function ensureDatabaseInitialized(): Promise<void> {
  if (!isDatabaseConfigured()) {
    return;
  }
  if (!initPromise) {
    initPromise = runBootstrap().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}
