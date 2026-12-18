import React, { useEffect, useState } from 'react';
import {
  X,
  Save,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Shield,
  ArrowLeft,
  ExternalLink,
  LogOut,
} from 'lucide-react';
import {
  ALLOWED_MANAGER_EMAIL,
  authFetch,
  disconnectWorkspace,
  getUserEmail,
  getWorkspaceToken,
  isInsideIframe,
  signInManagerWithGoogle,
} from '../lib/firebase';
import type { CompanySettingsMap, Employee } from '../types';

type SettingsSection = 'models' | 'workspace' | 'providers' | 'policies';

interface SettingsModalProps {
  open: boolean;
  initialSection?: SettingsSection;
  employees: Employee[];
  settings: CompanySettingsMap;
  onClose: () => void;
  onSaved: () => void;
  onOpenAdminPanel: () => void;
}

const VOICE_OPTIONS = ['Zephyr', 'Charon', 'Kore', 'Puck', 'Fenrir', 'Aoede'];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialSection = 'models',
  employees,
  settings,
  onClose,
  onSaved,
  onOpenAdminPanel,
}) => {
  const [section, setSection] = useState<SettingsSection>(initialSection);

  useEffect(() => {
    if (open) {
      setSection(initialSection);
      setWsConnected(Boolean(getWorkspaceToken()));
    }
  }, [open, initialSection]);

  // External Third-Party Provider Keys (write-only to server; NEVER includes Gemini key!)
  const [nvidiaKey, setNvidiaKey] = useState('');
  const [groqKey, setGroqKey] = useState('');
  const [openrouterKey, setOpenrouterKey] = useState('');

  // Workspace connection state inside Settings
  const [wsConnected, setWsConnected] = useState(Boolean(getWorkspaceToken()));
  const [wsTesting, setWsTesting] = useState(false);

  // Schedule, Notifications & Memory Settings
  const [workStartHour, setWorkStartHour] = useState(
    settings.work_schedule?.workStartHour ?? 9,
  );
  const [workEndHour, setWorkEndHour] = useState(
    settings.work_schedule?.workEndHour ?? 17,
  );
  const [socialEventsEnabled, setSocialEventsEnabled] = useState(
    settings.work_schedule?.socialEventsEnabled ?? true,
  );
  const [quietMode, setQuietMode] = useState(
    settings.notifications?.quietMode ?? false,
  );
  const [maxPerHour, setMaxPerHour] = useState(
    settings.notifications?.maxPerHour ?? 6,
  );
  const [isolateMemories, setIsolateMemories] = useState(
    settings.memory_policy?.isolateEmployeeMemories ?? true,
  );

  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const updateEmployeeConfig = async (
    empId: number,
    patch: { engine?: string; modelName?: string; voiceName?: string; canAccessWorkspace?: boolean },
  ) => {
    setSaving(true);
    try {
      await authFetch(`/api/employees/${empId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setNotice('تم تحديث إعدادات الموظف بنجاح.');
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  const handleConnectWorkspace = async () => {
    setWsTesting(true);
    setNotice(null);
    try {
      const res = await signInManagerWithGoogle();
      const email = getUserEmail(res.user);
      if (email !== ALLOWED_MANAGER_EMAIL) {
        setNotice(`يرجى ربط حساب المدير المعتمد فقط (${ALLOWED_MANAGER_EMAIL}).`);
        setWsConnected(false);
        return;
      }
      if (!res.accessToken) {
        setWsConnected(false);
        setNotice('تم تسجيل الدخول دون استلام رمز Google Workspace. يرجى الموافقة على صلاحيات Google في النافذة المنبثقة.');
        return;
      }
      const testRes = await authFetch('/api/workspace/test', { method: 'POST' });
      const data = await testRes.json();
      if (testRes.ok && data.connected) {
        setWsConnected(true);
        setNotice(data.message || 'تم ربط حساب Google Workspace بنجاح!');
        onSaved();
      } else {
        setWsConnected(false);
        setNotice(data.error || 'تعذر التحقق من ربط Google Workspace.');
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      setWsConnected(false);
      setNotice(
        code === 'auth/popup-blocked'
          ? 'المتصفح منع النافذة المنبثقة. اسمح بالنوافذ المنبثقة ثم اضغط "ربط Google Workspace".'
          : `تعذر إتمام ربط Google Workspace. إذا ظهرت شاشة "تم حظر إمكانية الوصول"، تأكد من إضافة ${ALLOWED_MANAGER_EMAIL} في Test users في Google Cloud Console للمشروع dotted-framing-jskhn.`,
      );
    } finally {
      setWsTesting(false);
    }
  };

  const handleTestWorkspace = async () => {
    setWsTesting(true);
    setNotice(null);
    try {
      const res = await authFetch('/api/workspace/test', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.connected) {
        setWsConnected(true);
        setNotice(data.message);
      } else {
        setWsConnected(false);
        setNotice(data.error || 'الاتصال بـ Google Workspace غير نشط حالياً.');
      }
    } finally {
      setWsTesting(false);
    }
  };

  const handleSaveExternalKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const res = await authFetch('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          key: 'provider_keys',
          value: {
            ...(nvidiaKey.trim() ? { nvidia: nvidiaKey.trim() } : {}),
            ...(groqKey.trim() ? { groq: groqKey.trim() } : {}),
            ...(openrouterKey.trim() ? { openrouter: openrouterKey.trim() } : {}),
          },
        }),
      });
      if (!res.ok) throw new Error('تعذر حفظ المفاتيح');
      setNvidiaKey('');
      setGroqKey('');
      setOpenrouterKey('');
      setNotice('تم حفظ مفاتيح المزودين الخارجيين بأمان على السيرفر.');
      onSaved();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'فشل الحفظ');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePolicies = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await Promise.all([
        authFetch('/api/settings', {
          method: 'PATCH',
          body: JSON.stringify({
            key: 'work_schedule',
            value: {
              workStartHour,
              workEndHour,
              socialEventsEnabled,
              allowVirtualAbsences: true,
            },
          }),
        }),
        authFetch('/api/settings', {
          method: 'PATCH',
          body: JSON.stringify({
            key: 'notifications',
            value: { quietMode, maxPerHour, proactiveUpdates: !quietMode },
          }),
        }),
        authFetch('/api/settings', {
          method: 'PATCH',
          body: JSON.stringify({
            key: 'memory_policy',
            value: { isolateEmployeeMemories: isolateMemories, sharedCompanyMemoryEnabled: true },
          }),
        }),
      ]);
      setNotice('تم حفظ سياسات الدوام والإشعارات والذاكرة.');
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xl my-6 flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">إعدادات شركة CalSync</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean Segmented Tabs */}
        <div className="px-6 pt-4">
          <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {[
              { id: 'models', label: 'الموظفون والنماذج' },
              { id: 'workspace', label: 'ربط Google Workspace' },
              { id: 'providers', label: 'محركات AI الخارجية' },
              { id: 'policies', label: 'الدوام والصلاحيات' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSection(t.id as typeof section)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  section === t.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6 space-y-5 max-h-[60vh] overflow-y-auto">
          {notice && (
            <div className="p-3 rounded-lg bg-slate-900 text-white text-xs leading-relaxed">
              {notice}
            </div>
          )}

          {section === 'models' && (
            <div className="divide-y divide-slate-100">
              {employees.map((emp) => (
                <div key={emp.id} className="py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <div className="sm:col-span-3 flex items-center gap-2.5">
                    <img
                      src={emp.avatarUrl}
                      alt={emp.nameAr}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover border border-slate-200"
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-900">{emp.nameAr}</div>
                      <div className="text-[11px] text-slate-500">{emp.roleAr}</div>
                    </div>
                  </div>

                  <div className="sm:col-span-3">
                    <select
                      value={emp.engine}
                      onChange={(e) => {
                        const eng = e.target.value;
                        const defaultModel =
                          eng === 'gemini'
                            ? 'gemini-4-hydrogen'
                            : eng === 'nvidia'
                              ? 'meta/llama-3.3-70b-instruct'
                              : eng === 'groq'
                                ? 'llama-3.3-70b-versatile'
                                : 'openai/gpt-4o-mini';
                        void updateEmployeeConfig(emp.id, { engine: eng, modelName: defaultModel });
                      }}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
                    >
                      <option value="gemini">Google Gemini</option>
                      <option value="nvidia">NVIDIA API</option>
                      <option value="groq">Groq API</option>
                      <option value="openrouter">OpenRouter API</option>
                    </select>
                  </div>

                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      defaultValue={emp.modelName}
                      onBlur={(e) => {
                        if (e.target.value.trim() !== emp.modelName) {
                          void updateEmployeeConfig(emp.id, { modelName: e.target.value.trim() });
                        }
                      }}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono-tabular"
                    />
                  </div>

                  <div className="sm:col-span-3 flex items-center gap-2">
                    <select
                      value={emp.voiceName}
                      onChange={(e) => updateEmployeeConfig(emp.id, { voiceName: e.target.value })}
                      className="flex-1 h-9 px-2 rounded-lg border border-slate-200 text-xs bg-white"
                    >
                      {VOICE_OPTIONS.map((v) => (
                        <option key={v} value={v}>
                          صوت: {v}
                        </option>
                      ))}
                    </select>
                    <label className="text-[11px] text-slate-600 flex items-center gap-1 whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={emp.canAccessWorkspace}
                        onChange={(e) =>
                          updateEmployeeConfig(emp.id, { canAccessWorkspace: e.target.checked })
                        }
                      />
                      <span>Drive</span>
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}

          {section === 'workspace' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {wsConnected ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
                  )}
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      حالة ربط Google Workspace ({ALLOWED_MANAGER_EMAIL})
                    </div>
                    <div className="text-xs text-slate-600">
                      {wsConnected
                        ? 'حساب Google Workspace متصل وجاهز لـ Drive وDocs وSheets وSlides وMeet وGmail.'
                        : 'سجّل الدخول بحساب Google من هنا لمنح صلاحية الوصول لخدمات Google Workspace.'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={wsTesting}
                  onClick={handleConnectWorkspace}
                  className="gsi-material-button"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg viewBox="0 0 48 48" className="w-full h-full block">
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {wsTesting
                        ? 'جاري تسجيل الدخول...'
                        : wsConnected
                          ? 'تحديث ربط Google Workspace'
                          : 'Sign in with Google (ربط Workspace)'}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={wsTesting}
                  onClick={handleTestWorkspace}
                  className="px-4 py-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
                >
                  اختبار الاتصال بـ Drive وMeet
                </button>

                {wsConnected && (
                  <button
                    type="button"
                    disabled={wsTesting}
                    onClick={async () => {
                      await disconnectWorkspace();
                      setWsConnected(false);
                      setNotice('تم فصل جلسة Google Workspace من المتصفح.');
                    }}
                    className="px-3.5 py-2.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50 inline-flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>فصل الربط</span>
                  </button>
                )}
              </div>

              {isInsideIframe() && typeof window !== 'undefined' && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 px-3 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors inline-flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>فتح CalSync في تبويب مستقل لربط Google Workspace دون قيود الإطار</span>
                </a>
              )}

              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900 leading-relaxed space-y-1.5">
                <p className="font-bold">لحل مشكلة «تم حظر إمكانية الوصول» من Google عند ربط Workspace:</p>
                <p>
                  افتح <span className="font-semibold">Google Cloud Console</span> للمشروع{' '}
                  <span className="font-mono-tabular font-bold">dotted-framing-jskhn</span>، ثم ادخل إلى{' '}
                  <span className="font-semibold">Google Auth Platform ← Audience / Test users</span> وأضف بريدك{' '}
                  <span className="font-mono-tabular font-bold">{ALLOWED_MANAGER_EMAIL}</span> في قائمة المختبرين. بعدها سيتم الربط فوراً دون أي حظر.
                </p>
              </div>
            </div>
          )}

          {section === 'providers' && (
            <form onSubmit={handleSaveExternalKeys} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                يتم حفظ مفاتيح المزودين الخارجيين على السيرفر بشكل آمن. محرك <strong>Google Gemini</strong> مفعّل تلقائياً على السيرفر ويعمل لجميع الموظفين مباشرة.
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-xs font-semibold text-slate-800 block mb-1">
                    NVIDIA API Key{' '}
                    <span className="font-normal text-slate-500">
                      ({settings.provider_keys_status?.nvidia ? 'مضبوط على السيرفر' : 'غير مضبوط'})
                    </span>
                  </label>
                  <input
                    type="password"
                    value={nvidiaKey}
                    onChange={(e) => setNvidiaKey(e.target.value)}
                    placeholder="nvapi-..."
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-800 block mb-1">
                    Groq API Key{' '}
                    <span className="font-normal text-slate-500">
                      ({settings.provider_keys_status?.groq ? 'مضبوط على السيرفر' : 'غير مضبوط'})
                    </span>
                  </label>
                  <input
                    type="password"
                    value={groqKey}
                    onChange={(e) => setGroqKey(e.target.value)}
                    placeholder="gsk_..."
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-800 block mb-1">
                    OpenRouter API Key{' '}
                    <span className="font-normal text-slate-500">
                      ({settings.provider_keys_status?.openrouter ? 'مضبوط على السيرفر' : 'غير مضبوط'})
                    </span>
                  </label>
                  <input
                    type="password"
                    value={openrouterKey}
                    onChange={(e) => setOpenrouterKey(e.target.value)}
                    placeholder="sk-or-..."
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs font-mono-tabular"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ المفاتيح الخارجية على السيرفر</span>
              </button>
            </form>
          )}

          {section === 'policies' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    ساعة بداية الدوام
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="23"
                    value={workStartHour}
                    onChange={(e) => setWorkStartHour(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    ساعة نهاية الدوام
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="23"
                    value={workEndHour}
                    onChange={(e) => setWorkEndHour(Number(e.target.value))}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono-tabular"
                  />
                </div>
              </div>

              <div className="space-y-2.5 text-xs text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={socialEventsEnabled}
                    onChange={(e) => setSocialEventsEnabled(e.target.checked)}
                  />
                  <span>تفعيل التفاعل الاجتماعي الطبيعي داخل المقر (الاستراحة والقهوة)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={quietMode}
                    onChange={(e) => setQuietMode(e.target.checked)}
                  />
                  <span>الوضع الهادئ (عدم إرسال إشعارات المبادرة غير العاجلة)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isolateMemories}
                    onChange={(e) => setIsolateMemories(e.target.checked)}
                  />
                  <span>عزل ذاكرة كل موظف عن الآخر مع إبقاء ذاكرة الشركة للمشاريع المشتركة</span>
                </label>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  الحد الأقصى للإشعارات في الساعة
                </label>
                <input
                  type="number"
                  min="1"
                  max="30"
                  value={maxPerHour}
                  onChange={(e) => setMaxPerHour(Number(e.target.value))}
                  className="w-32 h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono-tabular"
                />
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>صلاحيات Google Workspace المفعلة (مبدأ الحد الأدنى)</span>
                </div>
                <ul className="space-y-1 text-slate-600 list-disc list-inside">
                  <li>Drive (قراءة + إنشاء ملفات التطبيق فقط) للبحث وحفظ المخرجات دون حذف عشوائي.</li>
                  <li>Docs / Sheets / Slides لإنشاء التقارير والجداول والعروض التقديمية الحقيقية.</li>
                  <li>Calendar & Meet لجدولة الاجتماعات وإنشاء روابط Meet الفعلية.</li>
                  <li>Gmail (قراءة + مسودات) مع اشتراط موافقة المدير الصريحة قبل أي إرسال خارجي.</li>
                </ul>
              </div>

              <button
                type="button"
                disabled={saving}
                onClick={handleSavePolicies}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
              >
                حفظ السياسات
              </button>
            </div>
          )}
        </div>

        {/* Bottom Admin Panel Entry Button (تحت خالص في الإعدادات) */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            لإدارة مفاتيح API الخاصة بالموقع والتحكم المتقدم في النظام:
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAdminPanel();
            }}
            className="px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-2 transition-colors"
          >
            <Shield className="w-4 h-4 text-emerald-400" />
            <span>الدخول إلى لوحة الأدمن</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
