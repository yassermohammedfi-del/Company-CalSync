import React, { useEffect, useState } from 'react';
import {
  X,
  KeyRound,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  ShieldCheck,
  Cpu,
  RotateCcw,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';

interface AdminPanelModalProps {
  open: boolean;
  onClose: () => void;
  onDataUpdated: () => void;
}

interface AdminOverview {
  siteApiKey: {
    hasKey: boolean;
    preview: string | null;
    createdAt: string | null;
    lastUsedAt: string | null;
  };
  stats: {
    activeEmployees: number;
    completedTasks: number;
    pendingTasks: number;
    failedTasks: number;
  };
  recentAudit: Array<{
    id: number;
    actor: string;
    action: string;
    targetType: string;
    createdAt: string;
  }>;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  open,
  onClose,
  onDataUpdated,
}) => {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [freshApiKey, setFreshApiKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/overview');
      if (res.ok) {
        setOverview(await res.json());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void loadOverview();
    } else {
      setNotice(null);
    }
  }, [open]);

  if (!open) return null;

  const handleGenerateKey = async () => {
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await authFetch('/api/admin/api-key', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إنشاء مفتاح API');
      setFreshApiKey(data.apiKey);
      setNotice('تم إنشاء مفتاح API الخاص بموقع CalSync بنجاح. انسخه واحفظه في مكان آمن.');
      await loadOverview();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'فشل إنشاء المفتاح');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRevokeKey = async () => {
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await authFetch('/api/admin/api-key', { method: 'DELETE' });
      if (!res.ok) throw new Error('تعذر إلغاء المفتاح');
      setFreshApiKey(null);
      setNotice('تم إلغاء مفتاح API الخاص بالموقع.');
      await loadOverview();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'فشل الإلغاء');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyKey = async () => {
    if (!freshApiKey) return;
    await navigator.clipboard.writeText(freshApiKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSwitchAllGemini = async () => {
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await authFetch('/api/admin/switch-all-gemini', { method: 'POST' });
      if (!res.ok) throw new Error('تعذر تحويل الموظفين');
      setNotice('تم تحويل جميع الموظفين للعمل عبر Google Gemini فوراً.');
      onDataUpdated();
      await loadOverview();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'خطأ');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRetryFailed = async () => {
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await authFetch('/api/admin/retry-failed-tasks', { method: 'POST' });
      const data = await res.json();
      setNotice(`تمت إعادة تشغيل ${data.count ?? 0} مهمة متعثرة.`);
      onDataUpdated();
      await loadOverview();
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xl my-6">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="text-base font-bold">لوحة الأدمن — CalSync Admin</h3>
              <p className="text-[11px] text-slate-300">
                مفاتيح API الخاصة بالموقع، إدارة المحركات، ومراقبة التنفيذ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[78vh] overflow-y-auto">
          {notice && (
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 font-medium">
              {notice}
            </div>
          )}

          {/* Section 1: CalSync Website API Key */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-slate-900" />
                <h4 className="text-sm font-bold text-slate-900">
                  مفتاح API الخاص بموقع CalSync
                </h4>
              </div>
              <span className="text-xs font-medium text-slate-600">
                {overview?.siteApiKey.hasKey ? 'مفتاح مفعّل' : 'لا يوجد مفتاح بعد'}
              </span>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              أنشئ مفتاح API خاصاً بموقع CalSync لاستخدامه في ربط الأتمتة والتطبيقات الخارجية مع شركتك الافتراضية عبر نقاط{' '}
              <span className="font-mono-tabular text-slate-800">/api/v1/status</span> و{' '}
              <span className="font-mono-tabular text-slate-800">/api/v1/commands</span>.
            </p>

            {freshApiKey ? (
              <div className="p-3.5 rounded-lg bg-white border-2 border-emerald-500 space-y-2">
                <div className="text-[11px] font-bold text-emerald-700">
                  مفتاح API الجديد (انسخه الآن — يظهر كاملاً لمرة واحدة فقط):
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={freshApiKey}
                    dir="ltr"
                    className="flex-1 h-9 px-3 rounded border border-slate-200 bg-slate-50 text-xs font-mono-tabular text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={handleCopyKey}
                    className="h-9 px-3.5 rounded bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-800"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'تم النسخ' : 'نسخ المفتاح'}</span>
                  </button>
                </div>
              </div>
            ) : overview?.siteApiKey.hasKey ? (
              <div className="p-3 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-slate-500">المفتاح النشط: </span>
                  <span className="font-mono-tabular font-bold text-slate-900" dir="ltr">
                    {overview.siteApiKey.preview}
                  </span>
                </div>
                {overview.siteApiKey.lastUsedAt && (
                  <span className="text-[11px] text-slate-500">
                    آخر استخدام: {new Date(overview.siteApiKey.lastUsedAt).toLocaleString('ar-EG')}
                  </span>
                )}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={busyAction}
                onClick={handleGenerateKey}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>
                  {overview?.siteApiKey.hasKey
                    ? 'تجديد مفتاح API الخاص بالموقع'
                    : 'إنشاء مفتاح API الخاص بالموقع'}
                </span>
              </button>

              {overview?.siteApiKey.hasKey && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleRevokeKey}
                  className="px-3.5 py-2 rounded-lg border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50 inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>تعطيل المفتاح</span>
                </button>
              )}
            </div>

            <div className="p-3 rounded-lg bg-slate-900 text-slate-100 text-[11px] font-mono-tabular overflow-x-auto" dir="ltr">
              curl -H "X-CallSync-Key: {freshApiKey || 'cs_live_YOUR_KEY'}" {window.location.origin}/api/v1/status
            </div>
          </div>

          {/* Section 2: Quick Operational Controls */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="text-[11px] text-slate-500">الموظفون النشطون</div>
              <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-1">
                {loading ? '—' : overview?.stats.activeEmployees ?? 0}
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="text-[11px] text-slate-500">المهام المنجزة</div>
              <div className="text-xl font-bold font-mono-tabular text-emerald-700 mt-1">
                {loading ? '—' : overview?.stats.completedTasks ?? 0}
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="text-[11px] text-slate-500">قيد التنفيذ</div>
              <div className="text-xl font-bold font-mono-tabular text-blue-700 mt-1">
                {loading ? '—' : overview?.stats.pendingTasks ?? 0}
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="text-[11px] text-slate-500">مهام متعثرة</div>
              <div className="text-xl font-bold font-mono-tabular text-red-700 mt-1">
                {loading ? '—' : overview?.stats.failedTasks ?? 0}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={busyAction}
              onClick={handleSwitchAllGemini}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>تحويل جميع الموظفين إلى Google Gemini فوراً</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={handleRetryFailed}
              className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>إعادة تشغيل المهام المتعثرة</span>
            </button>
          </div>

          {/* Section 3: Recent Audit Logs */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-slate-700">آخر نشاطات النظام والأدمن</h4>
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-44 overflow-y-auto text-xs">
              {(overview?.recentAudit ?? []).length === 0 ? (
                <div className="p-3 text-slate-400 text-center">لا توجد سجلات بعد</div>
              ) : (
                overview?.recentAudit.map((item) => (
                  <div key={item.id} className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-900">{item.actor}</span>{' '}
                      <span className="text-slate-600 font-mono-tabular">({item.action})</span>
                    </div>
                    <span className="text-[11px] text-slate-400 font-mono-tabular">
                      {new Date(item.createdAt).toLocaleTimeString('ar-EG')}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
