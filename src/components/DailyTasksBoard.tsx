import React, { useState } from 'react';
import {
  Plus,
  ExternalLink,
  Pause,
  Play,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Clock,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import type { Employee, TaskItem, TaskStepItem } from '../types';

interface DailyTasksBoardProps {
  tasks: TaskItem[];
  employees: Employee[];
  filterEmployeeId?: number | null;
  onClearEmployeeFilter: () => void;
  onRefresh: () => void;
}

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  new: { label: 'جديدة', color: 'text-slate-700' },
  in_progress: { label: 'قيد التنفيذ', color: 'text-blue-700' },
  waiting_employee: { label: 'بانتظار موظف', color: 'text-amber-700' },
  waiting_approval: { label: 'بانتظار موافقة المدير', color: 'text-amber-700' },
  completed: { label: 'مكتملة', color: 'text-emerald-700' },
  failed: { label: 'فاشلة', color: 'text-red-700' },
  paused: { label: 'متوقفة', color: 'text-slate-500' },
};

const PRIORITY_LABELS: Record<string, string> = {
  urgent: 'عاجلة',
  high: 'عالية',
  medium: 'متوسطة',
  low: 'منخفضة',
};

export const DailyTasksBoard: React.FC<DailyTasksBoardProps> = ({
  tasks,
  employees,
  filterEmployeeId,
  onClearEmployeeFilter,
  onRefresh,
}) => {
  const [instruction, setInstruction] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [assignedId, setAssignedId] = useState<string>('auto');
  const [isRecurring, setIsRecurring] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [submitting, setSubmitting] = useState(false);
  const [expandedTaskId, setExpandedTaskId] = useState<number | null>(null);
  const [stepsByTask, setStepsByTask] = useState<Record<number, TaskStepItem[]>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const empMap = new Map(employees.map((e) => [e.id, e]));

  const filteredTasks = tasks.filter((t) => {
    if (filterEmployeeId && t.assignedEmployeeId !== filterEmployeeId) return false;
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    return true;
  });

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instruction.trim() || submitting) return;
    setSubmitting(true);
    setNotice(null);
    try {
      const res = await authFetch('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          instruction: instruction.trim(),
          priority,
          assignedEmployeeId: assignedId === 'auto' ? undefined : Number(assignedId),
          isRecurring,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إنشاء المهمة');
      setInstruction('');
      setIsRecurring(false);
      setNotice(`تم توجيه المهمة تلقائياً إلى ${data.assigneeName} وبدأ التنفيذ في الخلفية.`);
      onRefresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'فشل إضافة المهمة');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateTask = async (taskId: number, patch: Record<string, unknown>) => {
    await authFetch(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    onRefresh();
  };

  const handleApproveTask = async (taskId: number, approved: boolean) => {
    await authFetch(`/api/tasks/${taskId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approved }),
    });
    onRefresh();
  };

  const toggleExpand = async (taskId: number) => {
    if (expandedTaskId === taskId) {
      setExpandedTaskId(null);
      return;
    }
    setExpandedTaskId(taskId);
    const res = await authFetch(`/api/tasks/${taskId}/steps`);
    if (res.ok) {
      const data = await res.json();
      setStepsByTask((prev) => ({ ...prev, [taskId]: data.steps ?? [] }));
    }
  };

  return (
    <div className="space-y-6">
      {/* Daily Tasks Composer */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Daily Tasks — لوحة المهام اليومية</h2>
            <p className="text-xs text-slate-500">
              اكتب أي مهمة أو تعليمات وسيقوم الذكاء الاصطناعي بتحليلها وتوزيعها وتنفيذها في الخلفية حتى لو أغلقت المتصفح.
            </p>
          </div>
          {filterEmployeeId && (
            <button
              type="button"
              onClick={onClearEmployeeFilter}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              عرض مهام جميع الموظفين
            </button>
          )}
        </div>

        <form onSubmit={handleCreateTask} className="space-y-3">
          <textarea
            rows={2}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="مثال: ابحث عن أفضل التقنيات المناسبة لمشروع CalSync، أنشئ تقريراً عنها، وجهز عرض Slides في Google Drive..."
            className="w-full p-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white"
          />
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={assignedId}
              onChange={(e) => setAssignedId(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="auto">توزيع تلقائي ذكي (بواسطة سلمى)</option>
              {employees
                .filter((e) => !e.isTerminated)
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nameAr} — {e.roleAr}
                  </option>
                ))}
            </select>

            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high' | 'urgent')}
              className="h-9 px-3 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="low">أولوية: منخفضة</option>
              <option value="medium">أولوية: متوسطة</option>
              <option value="high">أولوية: عالية</option>
              <option value="urgent">أولوية: عاجلة</option>
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isRecurring}
                onChange={(e) => setIsRecurring(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>مهمة يومية متكررة</span>
            </label>

            <button
              type="submit"
              disabled={!instruction.trim() || submitting}
              className="mr-auto h-9 px-4 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{submitting ? 'جاري التوجيه...' : 'إضافة وتنفيذ'}</span>
            </button>
          </div>
        </form>

        {notice && (
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
            {notice}
          </div>
        )}
      </div>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {[
          { key: 'all', label: 'الكل' },
          { key: 'in_progress', label: 'قيد التنفيذ' },
          { key: 'waiting_approval', label: 'بانتظار موافقة' },
          { key: 'completed', label: 'مكتملة' },
          { key: 'failed', label: 'فاشلة' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              statusFilter === tab.key
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tasks List */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        {filteredTasks.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            لا توجد مهام مطابقة حالياً. أضف مهمة من الأعلى ليبدأ الموظفون تنفيذها فوراً.
          </div>
        ) : (
          filteredTasks.map((t) => {
            const assignee = t.assignedEmployeeId ? empMap.get(t.assignedEmployeeId) : null;
            const st = STATUS_LABELS[t.status] || { label: t.status, color: 'text-slate-700' };
            const isExpanded = expandedTaskId === t.id;

            return (
              <div key={t.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className={`font-semibold ${st.color}`}>{st.label}</span>
                      <span aria-hidden="true">·</span>
                      <span>الأولوية: {PRIORITY_LABELS[t.priority] || t.priority}</span>
                      <span aria-hidden="true">·</span>
                      <span>المسؤول: {assignee ? assignee.nameAr : 'غير محدد'}</span>
                      {t.isRecurring && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-blue-700">
                            <RefreshCw className="w-3 h-3" /> متكررة
                          </span>
                        </>
                      )}
                      {t.dueAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono-tabular">
                            <Clock className="w-3 h-3" />
                            {new Date(t.dueAt).toLocaleTimeString('ar-EG', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">{t.title}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{t.description}</p>
                  </div>

                  {/* Task Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={t.assignedEmployeeId ?? ''}
                      onChange={(e) =>
                        handleUpdateTask(t.id, {
                          assignedEmployeeId: Number(e.target.value),
                          status: t.status === 'waiting_employee' ? 'new' : t.status,
                        })
                      }
                      className="h-8 px-2 rounded-md border border-slate-200 text-xs bg-white text-slate-700"
                    >
                      {employees
                        .filter((e) => !e.isTerminated)
                        .map((e) => (
                          <option key={e.id} value={e.id}>
                            توجيه إلى: {e.nameAr}
                          </option>
                        ))}
                    </select>

                    {t.status === 'in_progress' || t.status === 'new' ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateTask(t.id, { status: 'paused' })}
                        className="h-8 px-2.5 rounded-md border border-slate-200 text-xs text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        <span>إيقاف</span>
                      </button>
                    ) : t.status === 'paused' || t.status === 'failed' ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateTask(t.id, { status: 'new' })}
                        className="h-8 px-2.5 rounded-md border border-slate-200 text-xs text-blue-700 hover:bg-blue-50 inline-flex items-center gap-1"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>تشغيل</span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => toggleExpand(t.id)}
                      className="h-8 px-2.5 rounded-md border border-slate-200 text-xs text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                    >
                      <span>التفاصيل</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Approval Gate for Sensitive Actions */}
                {t.status === 'waiting_approval' && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-amber-900">
                      تتضمن هذه المهمة إجراءً حساساً (حذف / إرسال خارجي / مشاركة) وتنتظر موافقة المدير الصريحة.
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleApproveTask(t.id, true)}
                        className="px-3 py-1.5 rounded-md bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>موافقة وتنفيذ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApproveTask(t.id, false)}
                        className="px-3 py-1.5 rounded-md bg-white border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-100 inline-flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>رفض</span>
                      </button>
                    </div>
                  </div>
                )}

                {t.driveFileUrl && (
                  <a
                    href={t.driveFileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>فتح الملف الناتج في Google Drive</span>
                  </a>
                )}

                {isExpanded && (
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    {t.resultSummary && (
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                        {t.resultSummary}
                      </div>
                    )}
                    {stepsByTask[t.id]?.length ? (
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-slate-700">سجل خطوات التنفيذ:</div>
                        {stepsByTask[t.id].map((step) => (
                          <div key={step.id} className="text-xs text-slate-600 flex items-center gap-2">
                            <span className="font-mono-tabular text-[11px] text-slate-400">
                              {new Date(step.createdAt).toLocaleTimeString('ar-EG')}
                            </span>
                            <span>{step.content}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
