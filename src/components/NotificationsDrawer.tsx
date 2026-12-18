import React from 'react';
import { X, CheckCircle2, XCircle, Bell } from 'lucide-react';
import { authFetch } from '../lib/firebase';
import type { NotificationItem } from '../types';

interface NotificationsDrawerProps {
  open: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
  onRefresh: () => void;
}

export const NotificationsDrawer: React.FC<NotificationsDrawerProps> = ({
  open,
  notifications,
  onClose,
  onRefresh,
}) => {
  if (!open) return null;

  const handleMarkAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    onRefresh();
  };

  const handleTaskApproval = async (taskId: number, approved: boolean) => {
    await authFetch(`/api/tasks/${taskId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approved }),
    });
    onRefresh();
  };

  const handleLeaveReview = async (leaveId: number, approved: boolean) => {
    await authFetch(`/api/leaves/${leaveId}/review`, {
      method: 'POST',
      body: JSON.stringify({ approved }),
    });
    onRefresh();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/35 flex justify-end">
      <div className="w-full max-w-md bg-white h-full border-r border-slate-200 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Bell className="w-4 h-4 text-blue-600" />
            <span>مركز الإشعارات والمبادرات</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              تحديد الكل كمقروء
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {notifications.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              لا توجد إشعارات حالياً.
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`p-4 space-y-2 ${n.isRead ? 'bg-white' : 'bg-blue-50/40'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">{n.title}</span>
                  <span className="font-mono-tabular text-[11px] text-slate-400">
                    {new Date(n.createdAt).toLocaleTimeString('ar-EG', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{n.body}</p>

                {n.relatedTaskId && n.type === 'approval_required' && (
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleTaskApproval(n.relatedTaskId!, true)}
                      className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3 h-3" /> موافقة
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTaskApproval(n.relatedTaskId!, false)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <XCircle className="w-3 h-3" /> رفض
                    </button>
                  </div>
                )}

                {n.relatedLeaveId && n.type === 'leave_request' && (
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleLeaveReview(n.relatedLeaveId!, true)}
                      className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3 h-3" /> قبول الإجازة
                    </button>
                    <button
                      type="button"
                      onClick={() => handleLeaveReview(n.relatedLeaveId!, false)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <XCircle className="w-3 h-3" /> رفض
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
