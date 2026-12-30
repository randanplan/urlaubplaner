import {
  boolean,
  doublePrecision,
  jsonb,
  integer,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type {
  AbsenceHistoryEvent,
  AbsenceStatus,
  AbsenceType,
  FederalState,
  HistoryAction,
  HistoryCategory,
  IsoWeekday,
  Role,
} from '../../shared/types.js';

export const teams = pgTable('teams', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  color: text('color').notNull().default('#2563eb'),
  minPresentEmployees: integer('min_present_employees').notNull().default(2),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const employees = pgTable('employees', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').$type<Role>().notNull().default('employee'),
  teamId: text('team_id').notNull().default('team-default'),
  department: text('department').notNull().default('Team'),
  position: text('position').notNull().default('Mitarbeiter/in'),
  annualAllowance: doublePrecision('annual_allowance').notNull().default(30),
  carryoverDays: doublePrecision('carryover_days').notNull().default(0),
  workingDays: jsonb('working_days').$type<IsoWeekday[]>().notNull().default([1, 2, 3, 4, 5]),
  color: text('color').notNull().default('#2563eb'),
  isActive: boolean('is_active').notNull().default(true),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const absences = pgTable('absences', {
  id: text('id').primaryKey(),
  employeeId: text('employee_id')
    .notNull()
    .references(() => employees.id, { onDelete: 'cascade' }),
  type: text('type').$type<AbsenceType>().notNull().default('vacation'),
  status: text('status').$type<AbsenceStatus>().notNull().default('pending'),
  startDate: text('start_date').notNull(), // YYYY-MM-DD
  endDate: text('end_date').notNull(), // YYYY-MM-DD
  isHalfDay: boolean('is_half_day').notNull().default(false),
  deductedDays: doublePrecision('deducted_days').notNull().default(0),
  substituteEmployeeId: text('substitute_employee_id').references(() => employees.id, {
    onDelete: 'set null',
  }),
  note: text('note'),
  adminNote: text('admin_note'),
  decidedBy: text('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  history: jsonb('history').$type<AbsenceHistoryEvent[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  category: text('category').$type<HistoryCategory>().notNull(),
  action: text('action').$type<HistoryAction>().notNull(),
  timestamp: timestamp('timestamp', { withTimezone: true }).notNull().defaultNow(),
  actorId: text('actor_id'),
  actorName: text('actor_name').notNull(),
  targetEmployeeId: text('target_employee_id'),
  targetEmployeeName: text('target_employee_name'),
  absenceId: text('absence_id'),
  summary: text('summary').notNull(),
  details: jsonb('details').$type<string[]>().notNull().default([]),
  note: text('note'),
});

export const teamSettings = pgTable('team_settings', {
  id: text('id').primaryKey(),
  teamName: text('team_name').notNull().default('Team Rheinland-Pfalz'),
  defaultState: text('default_state').$type<FederalState>().notNull().default('DE-RP'),
  minPresentEmployees: integer('min_present_employees').notNull().default(3),
  halfDayChristmasEve: boolean('half_day_christmas_eve').notNull().default(true),
  halfDayNewYearsEve: boolean('half_day_new_years_eve').notNull().default(true),
  notifyOnNewRequest: boolean('notify_on_new_request').notNull().default(true),
  notifyOnDecision: boolean('notify_on_decision').notNull().default(true),
  notifySubstitute: boolean('notify_substitute').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const authRateLimits = pgTable('auth_rate_limits', {
  key: text('key').primaryKey(),
  attempts: integer('attempts').notNull().default(0),
  firstAttemptAt: timestamp('first_attempt_at', { withTimezone: true }).notNull().defaultNow(),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type TeamRow = typeof teams.$inferSelect;
export type EmployeeRow = typeof employees.$inferSelect;
export type AbsenceRow = typeof absences.$inferSelect;
export type AuditLogRow = typeof auditLogs.$inferSelect;
export type TeamSettingsRow = typeof teamSettings.$inferSelect;
export type AuthRateLimitRow = typeof authRateLimits.$inferSelect;
