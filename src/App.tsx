import { useCallback, useEffect, useState } from 'react';
import { Bell, Settings } from 'lucide-react';
import { AdminPanelModal } from './components/AdminPanelModal';
import { CompanyManagementPanel } from './components/CompanyManagementPanel';
import { DailyTasksBoard } from './components/DailyTasksBoard';
import { EmployeeChatDrawer } from './components/EmployeeChatDrawer';
import { EmployeeProfileModal } from './components/EmployeeProfileModal';
import { MeetingsAndCallsPanel } from './components/MeetingsAndCallsPanel';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { OfficeFloorplan } from './components/OfficeFloorplan';
import { SettingsModal } from './components/SettingsModal';
import { VoiceCallModal } from './components/VoiceCallModal';
import { WorkspaceHub } from './components/WorkspaceHub';
import { auth } from './lib/firebase';
import type {
  AttendanceLog,
  AuditLogItem,
  CallLog,
  CompanySettingsMap,
  Employee,
  LeaveRequest,
  MeetingItem,
  MemoryItem,
  NotificationItem,
  TaskItem,
} from './types';

type ActiveTab = 'office' | 'tasks' | 'comms' | 'workspace' | 'management';

async function authenticatedFetch(
  url: string,
  options: RequestInit = {},
): Promise<Response> {
  await auth.authStateReady();

  const user = auth.currentUser;

  if (!user) {
    throw new Error('لازم تسجل الدخول الأول.');
  }

  const token = await user.getIdToken();

  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${token}`);

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return fetch(url, {
    ...options,
    headers,
    credentials: 'same-origin',
  });
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('office');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [callLogs, setCallLogs] = useState<CallLog[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLog[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [settings, setSettings] = useState<CompanySettingsMap>({});

  // Interactive Modals / Drawers
  const [chatEmployee, setChatEmployee] = useState<Employee | null>(null);
  const [voiceEmployee, setVoiceEmployee] = useState<Employee | null>(null);
  const [profileEmployee, setProfileEmployee] = useState<Employee | null>(null);
  const [meetingInvitee, setMeetingInvitee] = useState<Employee | null>(null);
  const [taskFilterEmpId, setTaskFilterEmpId] = useState<number | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<
    'models' | 'workspace' | 'providers' | 'policies'
  >('models');
  const [adminPanelOpen, setAdminPanelOpen] = useState(false);

  const [isCommandRunning, setIsCommandRunning] = useState(false);
  const [commandFeedback, setCommandFeedback] = useState<string | null>(null);

  const fetchBootstrap = useCallback(async () => {
    try {
      const res = await authenticatedFetch('/api/bootstrap');

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          console.error('Bootstrap access denied:', res.status);
        }
        return;
      }

      const data = await res.json();

      setEmployees(data.employees ?? []);
      setTasks(data.tasks ?? []);
      setNotifications(data.notifications ?? []);
      setMeetings(data.meetings ?? []);
      setCallLogs(data.callLogs ?? []);
      setAttendanceLogs(data.attendanceLogs ?? []);
      setLeaveRequests(data.leaveRequests ?? []);
      setAuditLogs(data.auditLogs ?? []);
      setMemories(data.memories ?? []);
      setSettings(data.settings ?? {});
    } catch (err) {
      console.error('Bootstrap fetch failed:', err);
    }
  }, []);

  // WebSocket: connect, disconnect, and reconnect with Firebase auth changes.
  useEffect(() => {
    let ws: WebSocket | null = null;
    let active = true;
    let connectionAttempt = 0;

    const connectOfficeWs = async (user: typeof auth.currentUser) => {
      const attempt = ++connectionAttempt;

      // Close any previous connection before opening a new one.
      if (ws) {
        ws.close();
        ws = null;
      }

      if (!user) {
        console.info('Office WebSocket: waiting for login.');
        return;
      }

      try {
        const token = await user.getIdToken();

        // Ignore stale attempts after logout, account changes, or unmount.
        if (!active || attempt !== connectionAttempt) {
          return;
        }

        const proto =
          window.location.protocol === 'https:' ? 'wss:' : 'ws:';

        const query = `?token=${encodeURIComponent(token)}`;

        const socket = new WebSocket(
          `${proto}//${window.location.host}/ws/office${query}`,
        );

        ws = socket;

        socket.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data) as {
              type: string;
              payload: unknown;
            };

            if (msg.type === 'employee:moved') {
              const p = msg.payload as Partial<Employee> & { id: number };

              setEmployees((prev) =>
                prev.map((e) =>
                  e.id === p.id ? { ...e, ...p } : e,
                ),
              );
            } else if (msg.type === 'employee:updated') {
              const p = msg.payload as Partial<Employee> & { id: number };

              setEmployees((prev) =>
                prev.map((e) =>
                  e.id === p.id ? { ...e, ...p } : e,
                ),
              );
            } else if (msg.type === 'employees:bulk_updated') {
              setEmployees(msg.payload as Employee[]);
            } else if (msg.type === 'task:updated') {
              const t = msg.payload as TaskItem;

              setTasks((prev) => {
                const exists = prev.some((x) => x.id === t.id);

                return exists
                  ? prev.map((x) => (x.id === t.id ? t : x))
                  : [t, ...prev];
              });
            } else if (msg.type === 'notification:created' && msg.payload) {
              const n = msg.payload as NotificationItem;
              setNotifications((prev) => [n, ...prev]);
            } else if (msg.type === 'call:logged' && msg.payload) {
              const c = msg.payload as CallLog;
              setCallLogs((prev) => [c, ...prev]);
            }
          } catch (error) {
            console.error('WebSocket message parsing failed:', error);
          }
        };

        socket.onerror = (error) => {
          console.error('Office WebSocket error:', error);
        };

        socket.onclose = () => {
          if (ws === socket) {
            ws = null;
          }
        };
      } catch (error) {
        if (active && attempt === connectionAttempt) {
          console.error('Office WebSocket connection failed:', error);
        }
      }
    };

    const unsubscribe = auth.onAuthStateChanged((user) => {
      void connectOfficeWs(user);
    });

    return () => {
      active = false;
      connectionAttempt++;
      unsubscribe();

      if (ws) {
        ws.close();
        ws = null;
      }
    };
  }, []);

  // Load application data after authentication and clear it after logout.
  useEffect(() => {
    let active = true;

    const loadAfterAuthentication = async () => {
      try {
        await auth.authStateReady();

        if (!active) return;

        if (auth.currentUser) {
          await fetchBootstrap();
        }
      } catch (error) {
        console.error('Authentication initialization failed:', error);
      }
    };

    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (user) {
        void fetchBootstrap();
      } else {
        setEmployees([]);
        setTasks([]);
        setNotifications([]);
        setMeetings([]);
        setCallLogs([]);
        setAttendanceLogs([]);
        setLeaveRequests([]);
        setAuditLogs([]);
        setMemories([]);
        setSettings({});
      }
    });

    void loadAfterAuthentication();

    return () => {
      active = false;
      unsubscribe();
    };
  }, [fetchBootstrap]);

  const handleSendCommand = async (command: string) => {
    setIsCommandRunning(true);
    setCommandFeedback(null);

    try {
      const res = await authenticatedFetch('/api/commands', {
        method: 'POST',
        body: JSON.stringify({ command }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'تعذر تنفيذ الأمر');
      }

      setCommandFeedback(data.message);

      if (data.audio?.audioBase64) {
        const audio = new Audio(
          `data:${data.audio.mimeType || 'audio/wav'};base64,${data.audio.audioBase64}`,
        );

        void audio.play();
      }

      await fetchBootstrap();
    } catch (err) {
      setCommandFeedback(
        err instanceof Error
          ? err.message
          : 'حدث خطأ في تنفيذ الأمر',
      );
    } finally {
      setIsCommandRunning(false);
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-8 sticky top-0 z-30">
        <button
          type="button"
          onClick={() => setActiveTab('office')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          CalSync
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          {[
            { id: 'office', label: 'المقر الافتراضي' },
            { id: 'tasks', label: 'Daily Tasks' },
            { id: 'comms', label: 'الاتصالات والاجتماعات' },
            { id: 'workspace', label: 'Workspace' },
            { id: 'management', label: 'الإدارة والذاكرة' },
          ].map((nav) => (
            <button
              key={nav.id}
              type="button"
              onClick={() => setActiveTab(nav.id as ActiveTab)}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeTab === nav.id
                  ? 'text-slate-900 border-blue-600 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              {nav.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setNotificationsOpen(true)}
            aria-label="الإشعارات"
            className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Bell className="w-4 h-4" />
            <span className="font-mono-tabular">{unreadCount}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsSection('models');
              setSettingsOpen(true);
            }}
            className="h-9 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>الإعدادات</span>
          </button>
        </div>
      </header>

      {/* Mobile Nav Strip */}
      <div className="md:hidden bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-2 overflow-x-auto">
        {[
          { id: 'office', label: 'المقر' },
          { id: 'tasks', label: 'المهام' },
          { id: 'comms', label: 'الاتصالات' },
          { id: 'workspace', label: 'Workspace' },
          { id: 'management', label: 'الإدارة' },
        ].map((nav) => (
          <button
            key={nav.id}
            type="button"
            onClick={() => setActiveTab(nav.id as ActiveTab)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 ${
              activeTab === nav.id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 bg-slate-100'
            }`}
          >
            {nav.label}
          </button>
        ))}
      </div>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto p-4 sm:p-6">
        {activeTab === 'office' && (
          <OfficeFloorplan
            employees={employees}
            onChat={(emp) => setChatEmployee(emp)}
            onVoiceCall={(emp) => setVoiceEmployee(emp)}
            onStartMeeting={(emp) => {
              setMeetingInvitee(emp);
              setActiveTab('comms');
            }}
            onViewTasks={(emp) => {
              setTaskFilterEmpId(emp.id);
              setActiveTab('tasks');
            }}
            onViewProfile={(emp) => setProfileEmployee(emp)}
            onSendCommand={handleSendCommand}
            isCommandRunning={isCommandRunning}
            commandFeedback={commandFeedback}
          />
        )}

        {activeTab === 'tasks' && (
          <DailyTasksBoard
            tasks={tasks}
            employees={employees}
            filterEmployeeId={taskFilterEmpId}
            onClearEmployeeFilter={() => setTaskFilterEmpId(null)}
            onRefresh={fetchBootstrap}
          />
        )}

        {activeTab === 'comms' && (
          <MeetingsAndCallsPanel
            employees={employees}
            meetings={meetings}
            callLogs={callLogs}
            initialInvitee={meetingInvitee}
            onRefresh={fetchBootstrap}
          />
        )}

        {activeTab === 'workspace' && (
          <WorkspaceHub
            onOpenWorkspaceSettings={() => {
              setSettingsSection('workspace');
              setSettingsOpen(true);
            }}
          />
        )}

        {activeTab === 'management' && (
          <CompanyManagementPanel
            employees={employees}
            attendanceLogs={attendanceLogs}
            leaveRequests={leaveRequests}
            memories={memories}
            auditLogs={auditLogs}
            onSelectEmployee={(emp) => setProfileEmployee(emp)}
            onRefresh={fetchBootstrap}
          />
        )}
      </main>

      {/* Modals & Drawers */}
      <EmployeeChatDrawer
        employee={chatEmployee}
        onClose={() => setChatEmployee(null)}
        onSwitchToVoiceCall={(emp) => {
          setChatEmployee(null);
          setVoiceEmployee(emp);
        }}
        onDataChanged={fetchBootstrap}
      />

      <VoiceCallModal
        employee={voiceEmployee}
        onClose={() => setVoiceEmployee(null)}
        onCallEnded={fetchBootstrap}
      />

      <EmployeeProfileModal
        employee={profileEmployee}
        onClose={() => setProfileEmployee(null)}
        onUpdated={fetchBootstrap}
      />

      <NotificationsDrawer
        open={notificationsOpen}
        notifications={notifications}
        onClose={() => setNotificationsOpen(false)}
        onRefresh={fetchBootstrap}
      />

      <SettingsModal
        open={settingsOpen}
        initialSection={settingsSection}
        employees={employees}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSaved={fetchBootstrap}
        onOpenAdminPanel={() => setAdminPanelOpen(true)}
      />

      <AdminPanelModal
        open={adminPanelOpen}
        onClose={() => setAdminPanelOpen(false)}
        onDataUpdated={fetchBootstrap}
      />
    </div>
  );
                         }
