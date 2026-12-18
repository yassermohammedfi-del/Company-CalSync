import React, { useState } from 'react';
import {
  Search,
  Check,
  X,
  UserCheck,
  Clock,
  Brain,
  Shield,
  CalendarClock,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import type {
  AttendanceLog,
  AuditLogItem,
  Employee,
  LeaveRequest,
  MemoryItem,
} from '../types';

interface CompanyManagementPanelProps {
  employees: Employee[];
  attendanceLogs: AttendanceLog[];
  leaveRequests: LeaveRequest[];
  memories: MemoryItem[];
  auditLogs: AuditLogItem[];
  onSelectEmployee: (emp: Employee) => void;
  onRefresh: () => void;
}

export const CompanyManagementPanel: React.FC<CompanyManagementPanelProps> = ({
  employees,
  attendanceLogs,
  leaveRequests,
  memories,
  auditLogs,
  onSelectEmployee,
  onRefresh,
}) => {
  const [memoryQuery, setMemoryQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MemoryItem[] | null>(null);
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryScope, setNewMemoryScope] = useState<'company' | 'employee'>('company');
  const [newMemoryEmpId, setNewMemoryEmpId] = useState<number>(employees[0]?.id || 1);
  const [simulating, setSimulating] = useState(false);

  const empMap = new Map(employees.map((e) => [e.id, e]));

  const handleSimulateAttendance = async (
    mode: 'morning_checkin' | 'virtual_absence_check' | 'end_of_day',
  ) => {
    setSimulating(true);
    try {
      await authFetch('/api/attendance/simulate', {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      onRefresh();
    } finally {
      setSimulating(false);
    }
  };

  const handleReviewLeave = async (leaveId: number, approved: boolean) => {
    await authFetch(`/api/leaves/${leaveId}/review`, {
      method: 'POST',
      body: JSON.stringify({ approved }),
    });
    onRefresh();
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memoryQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const res = await authFetch('/api/memories/search', {
      method: 'POST',
      body: JSON.stringify({ query: memoryQuery.trim() }),
    });
    if (res.ok) {
      const data = await res.json();
      setSearchResults(data.results ?? []);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemoryText.trim()) return;
    await authFetch('/api/memories', {
      method: 'POST',
      body: JSON.stringify({
        scope: newMemoryScope,
        employeeId: newMemoryScope === 'employee' ? newMemoryEmpId : null,
        content: newMemoryText.trim(),
      }),
    });
    setNewMemoryText('');
    onRefresh();
  };

  const displayedMemories = searchResults ?? memories;

  return (
    <div className="space-y-6">
      {/* Payroll & HR Summary Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">الهيكل الإداري والرواتب الافتراضية</h3>
            <p className="text-xs text-slate-500">
              جميع الرواتب افتراضية داخل محاكاة CalSync ولا تمثل تحويلات مالية حقيقية. اضغط على أي موظف لتعديل راتبه أو ترقيته أو فصله.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2.5 px-3 font-medium">الموظف</th>
                <th className="py-2.5 px-3 font-medium">المحرك</th>
                <th className="py-2.5 px-3 font-medium">الحضور / النشاط</th>
                <th className="py-2.5 px-3 font-medium">المهام</th>
                <th className="py-2.5 px-3 font-medium">التقييم</th>
                <th className="py-2.5 px-3 font-medium">الراتب الافتراضي</th>
                <th className="py-2.5 px-3 font-medium">إدارة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {employees.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={e.avatarUrl}
                        alt={e.nameAr}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-full object-cover border border-slate-200"
                      />
                      <div>
                        <div className="font-bold text-slate-900">{e.nameAr}</div>
                        <div className="text-[11px] text-slate-500">{e.roleAr}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono-tabular text-slate-700">
                    {e.engine.toUpperCase()}
                  </td>
                  <td className="py-3 px-3">
                    {e.isTerminated ? (
                      <span className="text-red-700 font-semibold">مفصول</span>
                    ) : (
                      <span>
                        {e.attendanceStatus} · {e.status}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 font-mono-tabular">
                    {e.completedTasksCount} مكتملة
                  </td>
                  <td className="py-3 px-3 font-mono-tabular">{e.rating.toFixed(1)} / 5.0</td>
                  <td className="py-3 px-3 font-mono-tabular font-semibold text-slate-900">
                    {e.salary.toLocaleString()} ج.م
                  </td>
                  <td className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => onSelectEmployee(e)}
                      className="px-3 py-1.5 rounded-md border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-800"
                    >
                      الملف والراتب
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Attendance & Leaves */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <CalendarClock className="w-4 h-4 text-blue-600" />
              <span>نظام الحضور والانصراف الافتراضي</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={simulating}
                onClick={() => handleSimulateAttendance('morning_checkin')}
                className="px-2.5 py-1 rounded-md border border-slate-200 text-[11px] font-medium hover:bg-slate-100"
              >
                بدء الدوام
              </button>
              <button
                type="button"
                disabled={simulating}
                onClick={() => handleSimulateAttendance('virtual_absence_check')}
                className="px-2.5 py-1 rounded-md border border-slate-200 text-[11px] font-medium hover:bg-slate-100"
              >
                اختبار غياب افتراضي
              </button>
              <button
                type="button"
                disabled={simulating}
                onClick={() => handleSimulateAttendance('end_of_day')}
                className="px-2.5 py-1 rounded-md border border-slate-200 text-[11px] font-medium hover:bg-slate-100"
              >
                نهاية الدوام
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto text-xs">
            {attendanceLogs.map((log) => {
              const emp = empMap.get(log.employeeId);
              return (
                <div key={log.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-900">{emp?.nameAr || 'موظف'}</span>
                    <span className="text-slate-500"> · {log.notes || log.status}</span>
                  </div>
                  <span className="font-mono-tabular text-slate-500">{log.date}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Leave Requests */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <UserCheck className="w-4 h-4 text-emerald-600" />
            <span>طلبات الإجازات</span>
          </div>
          {leaveRequests.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">لا توجد طلبات إجازة حالياً.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {leaveRequests.map((lr) => {
                const emp = empMap.get(lr.employeeId);
                return (
                  <div key={lr.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-bold text-slate-900">
                        {emp?.nameAr} · <span className="font-mono-tabular">{lr.leaveDate}</span>
                      </div>
                      <p className="text-slate-600">{lr.reason}</p>
                    </div>
                    {lr.status === 'pending' ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleReviewLeave(lr.id, true)}
                          className="px-2.5 py-1 rounded-md bg-emerald-600 text-white hover:bg-emerald-700 inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>موافقة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReviewLeave(lr.id, false)}
                          className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>رفض</span>
                        </button>
                      </div>
                    ) : (
                      <span
                        className={`font-semibold ${
                          lr.status === 'approved' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {lr.status === 'approved' ? 'مقبول' : 'مرفوض'}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Persistent Memory + Semantic Search + Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Brain className="w-4 h-4 text-blue-600" />
              <span>الذاكرة المستمرة والبحث الدلالي (Embeddings)</span>
            </div>
          </div>

          <form onSubmit={handleSemanticSearch} className="flex gap-2">
            <input
              type="text"
              value={memoryQuery}
              onChange={(e) => setMemoryQuery(e.target.value)}
              placeholder="ابحث بالمعنى في ذاكرة الشركة والموظفين..."
              className="flex-1 h-9 px-3 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-blue-600"
            />
            <button
              type="submit"
              className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-medium inline-flex items-center gap-1"
            >
              <Search className="w-3.5 h-3.5" />
              <span>بحث</span>
            </button>
          </form>

          <form onSubmit={handleAddMemory} className="flex flex-wrap gap-2">
            <select
              value={newMemoryScope}
              onChange={(e) => setNewMemoryScope(e.target.value as 'company' | 'employee')}
              className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="company">ذاكرة الشركة المشتركة</option>
              <option value="employee">ذاكرة موظف خاص</option>
            </select>
            {newMemoryScope === 'employee' && (
              <select
                value={newMemoryEmpId}
                onChange={(e) => setNewMemoryEmpId(Number(e.target.value))}
                className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
              >
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nameAr}
                  </option>
                ))}
              </select>
            )}
            <input
              type="text"
              value={newMemoryText}
              onChange={(e) => setNewMemoryText(e.target.value)}
              placeholder="أضف تعليماً أو معلومة دائمة..."
              className="flex-1 min-w-[180px] h-9 px-3 rounded-lg border border-slate-200 text-xs"
            />
            <button
              type="submit"
              className="h-9 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium"
            >
              حفظ
            </button>
          </form>

          <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto text-xs">
            {displayedMemories.map((m) => (
              <div key={m.id} className="py-2.5 space-y-0.5">
                <div className="text-[11px] font-semibold text-slate-500">
                  {m.scope === 'company'
                    ? 'ذاكرة الشركة المشتركة'
                    : `ذاكرة ${empMap.get(m.employeeId || 0)?.nameAr || 'موظف'}`}
                  {typeof m.score === 'number' && ` · تطابق ${(m.score * 100).toFixed(0)}%`}
                </div>
                <p className="text-slate-800 leading-relaxed">{m.content}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Shield className="w-4 h-4 text-slate-700" />
            <span>سجل التدقيق والعمليات (Audit Log)</span>
          </div>
          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto text-xs">
            {auditLogs.map((a) => (
              <div key={a.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-bold text-slate-900">{a.actor}</span>
                  <span className="text-slate-600"> · {a.action}</span>
                  <span className="text-slate-400"> ({a.targetType})</span>
                </div>
                <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0 inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {new Date(a.createdAt).toLocaleTimeString('ar-EG')}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
