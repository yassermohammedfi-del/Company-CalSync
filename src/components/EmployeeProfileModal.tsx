import React, { useEffect, useState } from 'react';
import { X, Award, TrendingUp, TrendingDown, UserX, UserCheck, CalendarPlus } from 'lucide-react';
import { authFetch } from '../lib/firebase';
import type { AttendanceLog, Employee, LeaveRequest, MemoryItem, TaskItem } from '../types';

interface EmployeeProfileModalProps {
  employee: Employee | null;
  onClose: () => void;
  onUpdated: () => void;
}

export const EmployeeProfileModal: React.FC<EmployeeProfileModalProps> = ({
  employee,
  onClose,
  onUpdated,
}) => {
  const [profileData, setProfileData] = useState<{
    tasks: TaskItem[];
    attendance: AttendanceLog[];
    leaves: LeaveRequest[];
    memories: MemoryItem[];
  } | null>(null);
  const [salaryInput, setSalaryInput] = useState<number>(0);
  const [roleArInput, setRoleArInput] = useState<string>('');
  const [ratingInput, setRatingInput] = useState<number>(4.8);
  const [reaction, setReaction] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!employee) return;
    setSalaryInput(employee.salary);
    setRoleArInput(employee.roleAr);
    setRatingInput(employee.rating);
    setReaction(null);

    authFetch(`/api/employees/${employee.id}/profile`)
      .then((r) => r.json())
      .then((d) => setProfileData(d))
      .catch(() => setProfileData(null));
  }, [employee?.id]);

  if (!employee) return null;

  const applyHrUpdate = async (patch: Record<string, unknown>) => {
    setSaving(true);
    try {
      const res = await authFetch(`/api/employees/${employee.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (data.reactionNote) setReaction(data.reactionNote);
      onUpdated();
    } finally {
      setSaving(false);
    }
  };

  const requestLeaveForEmployee = async () => {
    setSaving(true);
    try {
      await authFetch(`/api/employees/${employee.id}/leave-request`, {
        method: 'POST',
        body: JSON.stringify({
          reason: 'طلب إجازة مجدولة ليوم واحد',
        }),
      });
      setReaction(`${employee.nameAr}: تم إرسال طلب الإجازة إلى مركز الإشعارات للموافقة.`);
      onUpdated();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xl my-6">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src={employee.avatarUrl}
              alt={employee.nameAr}
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-full object-cover border border-slate-200"
            />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {employee.nameAr} ({employee.name})
              </h3>
              <p className="text-xs text-slate-500">
                {employee.roleAr} · {employee.attendanceStatus} · {employee.status}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
          {reaction && (
            <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 font-medium">
              {reaction}
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div className="p-3 rounded-lg border border-slate-200">
              <div className="text-[11px] text-slate-500">الراتب الافتراضي</div>
              <div className="text-sm font-bold font-mono-tabular text-slate-900 mt-1">
                {employee.salary.toLocaleString()} ج.م
              </div>
            </div>
            <div className="p-3 rounded-lg border border-slate-200">
              <div className="text-[11px] text-slate-500">المهام المكتملة</div>
              <div className="text-sm font-bold font-mono-tabular text-slate-900 mt-1">
                {employee.completedTasksCount}
              </div>
            </div>
            <div className="p-3 rounded-lg border border-slate-200">
              <div className="text-[11px] text-slate-500">أيام الغياب / التأخير</div>
              <div className="text-sm font-bold font-mono-tabular text-slate-900 mt-1">
                {employee.absenceDays} / {employee.lateCount}
              </div>
            </div>
            <div className="p-3 rounded-lg border border-slate-200">
              <div className="text-[11px] text-slate-500">الكفاءة والتقييم</div>
              <div className="text-sm font-bold font-mono-tabular text-slate-900 mt-1">
                {employee.rating.toFixed(1)} / 5.0
              </div>
            </div>
          </div>

          {/* Salary & Promotion Controls */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="text-xs font-bold text-slate-900">إدارة الراتب والترقية والصلاحيات</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-slate-500">تعديل الراتب (افتراضي)</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    value={salaryInput}
                    onChange={(e) => setSalaryInput(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono-tabular"
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => applyHrUpdate({ salary: salaryInput })}
                    className="px-3 h-9 rounded-lg bg-slate-900 text-white text-xs font-medium shrink-0"
                  >
                    حفظ
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-slate-500">المسمى الوظيفي / الترقية</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={roleArInput}
                    onChange={(e) => setRoleArInput(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => applyHrUpdate({ roleAr: roleArInput })}
                    className="px-3 h-9 rounded-lg bg-slate-900 text-white text-xs font-medium shrink-0"
                  >
                    ترقية
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-slate-500">التقييم (1.0 - 5.0)</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="0.1"
                    min="1"
                    max="5"
                    value={ratingInput}
                    onChange={(e) => setRatingInput(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono-tabular"
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => applyHrUpdate({ rating: ratingInput })}
                    className="px-3 h-9 rounded-lg bg-slate-900 text-white text-xs font-medium shrink-0"
                  >
                    تحديث
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={saving}
                onClick={() => applyHrUpdate({ salary: employee.salary + 1500 })}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-emerald-700 hover:bg-emerald-50 inline-flex items-center gap-1"
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>زيادة راتب +1,500</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => applyHrUpdate({ salary: Math.max(2000, employee.salary - 1000) })}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-amber-700 hover:bg-amber-50 inline-flex items-center gap-1"
              >
                <TrendingDown className="w-3.5 h-3.5" />
                <span>تخفيض راتب -1,000</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => applyHrUpdate({ bonusAmount: 2000 })}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-blue-700 hover:bg-blue-50 inline-flex items-center gap-1"
              >
                <Award className="w-3.5 h-3.5" />
                <span>منح مكافأة 2,000</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={requestLeaveForEmployee}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                <span>طلب إجازة للموظف</span>
              </button>

              {employee.isTerminated ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => applyHrUpdate({ isTerminated: false })}
                  className="mr-auto px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 inline-flex items-center gap-1"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>إعادة توظيف</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => applyHrUpdate({ isTerminated: true })}
                  className="mr-auto px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 inline-flex items-center gap-1"
                >
                  <UserX className="w-3.5 h-3.5" />
                  <span>فصل الموظف</span>
                </button>
              )}
            </div>
          </div>

          {/* Isolated Memory & History */}
          {profileData && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="text-xs font-bold text-slate-900">الذاكرة المستقلة للموظف</div>
                <div className="space-y-2 max-h-40 overflow-y-auto text-xs text-slate-600">
                  {profileData.memories.length === 0 ? (
                    <p>لا توجد ذكريات مسجلة بعد.</p>
                  ) : (
                    profileData.memories.map((m) => (
                      <div key={m.id} className="pb-1.5 border-b border-slate-100">
                        {m.content}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="text-xs font-bold text-slate-900">آخر سجل الحضور والمهام</div>
                <div className="space-y-2 max-h-40 overflow-y-auto text-xs text-slate-600">
                  {profileData.attendance.slice(0, 6).map((a) => (
                    <div key={a.id} className="pb-1.5 border-b border-slate-100 flex justify-between">
                      <span>{a.notes || a.status}</span>
                      <span className="font-mono-tabular text-slate-400">{a.date}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
