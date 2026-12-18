import {
  boolean,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  name: text('name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const employees = pgTable('employees', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  nameAr: text('name_ar').notNull(),
  role: text('role').notNull(),
  roleAr: text('role_ar').notNull(),
  avatarUrl: text('avatar_url').notNull(),
  engine: text('engine').notNull().default('gemini'),
  modelName: text('model_name').notNull().default('gemini-4-hydrogen'),
  voiceName: text('voice_name').notNull().default('Zephyr'),
  salary: integer('salary').notNull().default(12000),
  rating: real('rating').notNull().default(4.8),
  status: text('status').notNull().default('متصل'),
  attendanceStatus: text('attendance_status').notNull().default('حاضر'),
  x: real('x').notNull().default(50),
  y: real('y').notNull().default(50),
  targetX: real('target_x').notNull().default(50),
  targetY: real('target_y').notNull().default(50),
  locationZone: text('location_zone').notNull().default('desk'),
  isTerminated: boolean('is_terminated').notNull().default(false),
  canAccessWorkspace: boolean('can_access_workspace').notNull().default(true),
  personalityPrompt: text('personality_prompt').notNull(),
  workStartHour: integer('work_start_hour').notNull().default(9),
  workEndHour: integer('work_end_hour').notNull().default(17),
  achievementsCount: integer('achievements_count').notNull().default(0),
  completedTasksCount: integer('completed_tasks_count').notNull().default(0),
  lateTasksCount: integer('late_tasks_count').notNull().default(0),
  absenceDays: integer('absence_days').notNull().default(0),
  lateCount: integer('late_count').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const tasks = pgTable('tasks', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  assignedEmployeeId: integer('assigned_employee_id').references(() => employees.id),
  collaboratorIds: jsonb('collaborator_ids').$type<number[]>().default([]).notNull(),
  priority: text('priority').notNull().default('medium'),
  status: text('status').notNull().default('new'),
  dueAt: timestamp('due_at'),
  isRecurring: boolean('is_recurring').notNull().default(false),
  recurrenceIntervalMinutes: integer('recurrence_interval_minutes').default(1440),
  lastRunAt: timestamp('last_run_at'),
  resultSummary: text('result_summary'),
  driveFileUrl: text('drive_file_url'),
  driveFileId: text('drive_file_id'),
  requiresApproval: boolean('requires_approval').notNull().default(false),
  approvalStatus: text('approval_status').default('none'),
  approvalPayload: jsonb('approval_payload').$type<Record<string, unknown> | null>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const taskSteps = pgTable('task_steps', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').references(() => tasks.id).notNull(),
  employeeId: integer('employee_id').references(() => employees.id),
  stepType: text('step_type').notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: serial('id').primaryKey(),
  channelType: text('channel_type').notNull().default('direct'),
  employeeId: integer('employee_id').references(() => employees.id),
  meetingId: integer('meeting_id'),
  sender: text('sender').notNull(),
  content: text('content').notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown> | null>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const callLogs = pgTable('call_logs', {
  id: serial('id').primaryKey(),
  callType: text('call_type').notNull(),
  initiator: text('initiator').notNull(),
  target: text('target').notNull(),
  status: text('status').notNull().default('completed'),
  transcript: jsonb('transcript').$type<Array<{ speaker: string; text: string; timestamp: string }>>().default([]).notNull(),
  outcome: text('outcome'),
  durationSec: integer('duration_sec').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const meetings = pgTable('meetings', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  meetingType: text('meeting_type').notNull().default('internal'),
  meetUri: text('meet_uri'),
  spaceName: text('space_name'),
  calendarEventId: text('calendar_event_id'),
  scheduledAt: timestamp('scheduled_at').defaultNow().notNull(),
  invitees: jsonb('invitees').$type<string[]>().default([]).notNull(),
  summary: text('summary'),
  status: text('status').notNull().default('scheduled'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const attendanceLogs = pgTable('attendance_logs', {
  id: serial('id').primaryKey(),
  employeeId: integer('employee_id').references(() => employees.id).notNull(),
  date: text('date').notNull(),
  checkInAt: timestamp('check_in_at'),
  checkOutAt: timestamp('check_out_at'),
  status: text('status').notNull(),
  hoursWorked: real('hours_worked').default(0).notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const leaveRequests = pgTable('leave_requests', {
  id: serial('id').primaryKey(),
  employeeId: integer('employee_id').references(() => employees.id).notNull(),
  leaveDate: text('leave_date').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('pending'),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const memories = pgTable('memories', {
  id: serial('id').primaryKey(),
  scope: text('scope').notNull().default('employee'),
  employeeId: integer('employee_id').references(() => employees.id),
  category: text('category').notNull().default('general'),
  content: text('content').notNull(),
  embedding: jsonb('embedding').$type<number[] | null>(),
  importance: integer('importance').notNull().default(3),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  employeeId: integer('employee_id').references(() => employees.id),
  type: text('type').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  isRead: boolean('is_read').notNull().default(false),
  actionRequired: boolean('action_required').notNull().default(false),
  relatedTaskId: integer('related_task_id'),
  relatedLeaveId: integer('related_leave_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actor: text('actor').notNull(),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id'),
  details: jsonb('details').$type<Record<string, unknown> | null>(),
  status: text('status').notNull().default('success'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const companySettings = pgTable('company_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
