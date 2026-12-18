export interface Employee {
  id: number;
  slug: string;
  name: string;
  nameAr: string;
  role: string;
  roleAr: string;
  avatarUrl: string;
  engine: 'gemini' | 'nvidia' | 'groq' | 'openrouter';
  modelName: string;
  voiceName: string;
  salary: number;
  rating: number;
  status: string;
  attendanceStatus: string;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  locationZone: string;
  isTerminated: boolean;
  canAccessWorkspace: boolean;
  workStartHour: number;
  workEndHour: number;
  achievementsCount: number;
  completedTasksCount: number;
  lateTasksCount: number;
  absenceDays: number;
  lateCount: number;
}

export interface TaskItem {
  id: number;
  title: string;
  description: string;
  assignedEmployeeId: number | null;
  collaboratorIds: number[];
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status:
    | 'new'
    | 'in_progress'
    | 'waiting_employee'
    | 'waiting_approval'
    | 'completed'
    | 'failed'
    | 'paused';
  dueAt: string | null;
  isRecurring: boolean;
  recurrenceIntervalMinutes: number | null;
  lastRunAt: string | null;
  resultSummary: string | null;
  driveFileUrl: string | null;
  driveFileId: string | null;
  requiresApproval: boolean;
  approvalStatus: string | null;
  approvalPayload: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskStepItem {
  id: number;
  taskId: number;
  employeeId: number | null;
  stepType: string;
  content: string;
  createdAt: string;
}

export interface ChatMessage {
  id: number;
  channelType: string;
  employeeId: number | null;
  sender: 'manager' | 'employee' | 'system';
  content: string;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

export interface CallLog {
  id: number;
  callType: string;
  initiator: string;
  target: string;
  status: string;
  transcript: Array<{ speaker: string; text: string; timestamp: string }>;
  outcome: string | null;
  durationSec: number;
  createdAt: string;
}

export interface MeetingItem {
  id: number;
  title: string;
  meetingType: 'internal' | 'google_meet';
  meetUri: string | null;
  spaceName: string | null;
  calendarEventId: string | null;
  scheduledAt: string;
  invitees: string[];
  summary: string | null;
  status: string;
  createdAt: string;
}

export interface AttendanceLog {
  id: number;
  employeeId: number;
  date: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  status: string;
  hoursWorked: number;
  notes: string | null;
  createdAt: string;
}

export interface LeaveRequest {
  id: number;
  employeeId: number;
  leaveDate: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedAt: string | null;
  createdAt: string;
}

export interface MemoryItem {
  id: number;
  scope: 'employee' | 'company';
  employeeId: number | null;
  category: string;
  content: string;
  importance: number;
  score?: number;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  employeeId: number | null;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  actionRequired: boolean;
  relatedTaskId: number | null;
  relatedLeaveId: number | null;
  createdAt: string;
}

export interface AuditLogItem {
  id: number;
  actor: string;
  action: string;
  targetType: string;
  targetId: string | null;
  details: Record<string, unknown> | null;
  status: string;
  createdAt: string;
}

export interface CompanySettingsMap {
  work_schedule?: {
    workStartHour: number;
    workEndHour: number;
    allowVirtualAbsences: boolean;
    socialEventsEnabled: boolean;
  };
  notifications?: {
    maxPerHour: number;
    quietMode: boolean;
    proactiveUpdates: boolean;
  };
  provider_keys_status?: {
    nvidia: boolean;
    groq: boolean;
    openrouter: boolean;
    gemini: boolean;
  };
  workspace_permissions?: {
    autoReadAllowed: boolean;
    autoCreateDrafts: boolean;
    requireApprovalForDelete: boolean;
    requireApprovalForEmailSend: boolean;
    requireApprovalForExternalShare: boolean;
  };
  memory_policy?: {
    isolateEmployeeMemories: boolean;
    sharedCompanyMemoryEnabled: boolean;
  };
}
