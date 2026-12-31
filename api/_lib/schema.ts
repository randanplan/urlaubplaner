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
  ShiftAssignmentSource,
  ShiftGroupMode,
  ShiftSwapStatus,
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
  notifyShiftSwap: boolean('notify_shift_swap').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const authRateLimits = pgTable('auth_rate_limits', {
  key: text('key').primaryKey(),
  attempts: integer('attempts').notNull().default(0),
  firstAttemptAt: timestamp('first_attempt_at', { withTimezone: true }).notNull().defaultNow(),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const shiftTemplates = pgTable('shift_templates', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  shortCode: text('short_code').notNull(),
  startTime: text('start_time').notNull(),
  endTime: text('end_time').notNull(),
  breakMinutes: integer('break_minutes').notNull().default(30),
  color: text('color').notNull().default('#1D4ED8'),
  isBackoffice: boolean('is_backoffice').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(10),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const shiftGroups = pgTable('shift_groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  mode: text('mode').$type<ShiftGroupMode>().notNull().default('fixed'),
  primaryTemplateId: text('primary_template_id').notNull(),
  secondaryTemplateId: text('secondary_template_id'),
  anchorWeekStart: text('anchor_week_start').notNull(), // YYYY-MM-DD
  memberEmployeeIds: jsonb('member_employee_ids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const shiftRotations = pgTable('shift_rotations', {
  employeeId: text('employee_id')
    .primaryKey()
    .references(() => employees.id, { onDelete: 'cascade' }),
  templateIds: jsonb('template_ids').$type<string[]>().notNull().default([]),
  anchorWeekStart: text('anchor_week_start').notNull(), // YYYY-MM-DD
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const shiftAssignments = pgTable('shift_assignments', {
  id: text('id').primaryKey(),
  employeeId: text('employee_id')
    .notNull()
    .references(() => employees.id, { onDelete: 'cascade' }),
  date: text('date').notNull(), // YYYY-MM-DD
  templateId: text('template_id').references(() => shiftTemplates.id, { onDelete: 'set null' }),
  customLabel: text('custom_label'),
  customStartTime: text('custom_start_time'),
  customEndTime: text('custom_end_time'),
  customBreakMinutes: integer('custom_break_minutes'),
  note: text('note'),
  source: text('source').$type<ShiftAssignmentSource>().notNull().default('manual'),
  updatedBy: text('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const shiftSwapRequests = pgTable('shift_swap_requests', {
  id: text('id').primaryKey(),
  requesterId: text('requester_id')
    .notNull()
    .references(() => employees.id, { onDelete: 'cascade' }),
  targetEmployeeId: text('target_employee_id')
    .notNull()
    .references(() => employees.id, { onDelete: 'cascade' }),
  requesterDate: text('requester_date').notNull(),
  targetDate: text('target_date').notNull(),
  status: text('status').$type<ShiftSwapStatus>().notNull().default('pending_colleague'),
  note: text('note'),
  adminNote: text('admin_note'),
  colleagueRespondedAt: timestamp('colleague_responded_at', { withTimezone: true }),
  decidedBy: text('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type TeamRow = typeof teams.$inferSelect;
export type EmployeeRow = typeof employees.$inferSelect;
export type AbsenceRow = typeof absences.$inferSelect;
export type AuditLogRow = typeof auditLogs.$inferSelect;
export type TeamSettingsRow = typeof teamSettings.$inferSelect;
export type AuthRateLimitRow = typeof authRateLimits.$inferSelect;
export type ShiftTemplateRow = typeof shiftTemplates.$inferSelect;
export type ShiftGroupRow = typeof shiftGroups.$inferSelect;
export type ShiftRotationRow = typeof shiftRotations.$inferSelect;
export type ShiftAssignmentRow = typeof shiftAssignments.$inferSelect;
export type ShiftSwapRequestRow = typeof shiftSwapRequests.$inferSelect;
