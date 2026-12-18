import React, { useEffect, useState } from 'react';
import {
  FolderPlus,
  Search,
  FileText,
  Table2,
  Presentation,
  Mail,
  Calendar,
  CheckSquare,
  ExternalLink,
  Sparkles,
  AlertTriangle,
  ShieldCheck,
  Link2,
} from 'lucide-react';
import {
  ALLOWED_MANAGER_EMAIL,
  authFetch,
  getUserEmail,
  getWorkspaceToken,
  signInManagerWithGoogle,
} from '../lib/firebase';

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  modifiedTime?: string;
}

interface WorkspaceHubProps {
  onOpenWorkspaceSettings?: () => void;
}

export const WorkspaceHub: React.FC<WorkspaceHubProps> = ({ onOpenWorkspaceSettings }) => {
  const [driveQuery, setDriveQuery] = useState('');
  const [driveFiles, setDriveFiles] = useState<DriveFile[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<
    Array<{ id: string; summary?: string; start?: { dateTime?: string; date?: string }; htmlLink?: string }>
  >([]);
  const [gmailMessages, setGmailMessages] = useState<
    Array<{ id: string; subject: string; from: string; date: string; snippet: string }>
  >([]);
  const [googleTasks, setGoogleTasks] = useState<
    Array<{ id: string; title: string; status: string }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [workspaceLinked, setWorkspaceLinked] = useState(Boolean(getWorkspaceToken()));
  const [linkingWorkspace, setLinkingWorkspace] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<{ fileName: string; analysis: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Creation forms
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [createType, setCreateType] = useState<'doc' | 'sheet' | 'slides' | 'folder'>('doc');

  // Email Draft + Explicit Manager Confirmation Dialog
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [confirmSendModal, setConfirmSendModal] = useState(false);

  const loadWorkspaceData = async (q = '') => {
    if (!getWorkspaceToken()) {
      setWorkspaceLinked(false);
      return;
    }
    setWorkspaceLinked(true);
    setLoading(true);
    setNotice(null);
    try {
      const [driveRes, calRes, mailRes, taskRes] = await Promise.all([
        authFetch(`/api/workspace/drive?q=${encodeURIComponent(q)}`),
        authFetch('/api/workspace/calendar'),
        authFetch('/api/workspace/gmail'),
        authFetch('/api/workspace/tasks'),
      ]);

      if (driveRes.ok) {
        const d = await driveRes.json();
        setDriveFiles(d.files ?? []);
      } else {
        const err = await driveRes.json().catch(() => ({}));
        if (err.error) setNotice(err.error);
      }
      if (calRes.ok) {
        const c = await calRes.json();
        setCalendarEvents(c.events ?? []);
      }
      if (mailRes.ok) {
        const m = await mailRes.json();
        setGmailMessages(m.messages ?? []);
      }
      if (taskRes.ok) {
        const t = await taskRes.json();
        setGoogleTasks(t.tasks ?? []);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'تعذر تحميل بيانات Google Workspace');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWorkspaceData();
  }, []);

  const handleLinkWorkspace = async () => {
    setLinkingWorkspace(true);
    setNotice(null);
    try {
      const res = await signInManagerWithGoogle();
      const email = getUserEmail(res.user);
      if (email !== ALLOWED_MANAGER_EMAIL) {
        setNotice(`يرجى ربط حساب المدير المعتمد فقط (${ALLOWED_MANAGER_EMAIL}).`);
        return;
      }
      if (!res.accessToken) {
        setNotice('يرجى الموافقة على صلاحيات Google Workspace في النافذة المنبثقة لإتمام الربط.');
        return;
      }
      setWorkspaceLinked(true);
      await loadWorkspaceData(driveQuery);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      setNotice(`تعذر ربط Google Workspace (${code || 'OAuth'}). يمكنك أيضاً تجربة الربط من الإعدادات ← ربط Google Workspace.`);
    } finally {
      setLinkingWorkspace(false);
    }
  };

  const handleAnalyzeFile = async (file: DriveFile) => {
    setNotice(`جاري تحليل "${file.name}"...`);
    try {
      const res = await authFetch('/api/workspace/analyze-file', {
        method: 'POST',
        body: JSON.stringify({ fileId: file.id, mimeType: file.mimeType }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر تحليل الملف');
      setAnalysisResult({ fileName: data.fileName, analysis: data.analysis });
      setNotice(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'فشل تحليل الملف');
    }
  };

  const handleCreateArtifact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setNotice(null);
    try {
      let url = '';
      if (createType === 'folder') {
        const res = await authFetch('/api/workspace/drive/folder', {
          method: 'POST',
          body: JSON.stringify({ name: newTitle.trim() }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error);
        url = d.folder.webViewLink;
      } else if (createType === 'doc') {
        const res = await authFetch('/api/workspace/docs', {
          method: 'POST',
          body: JSON.stringify({ title: newTitle.trim(), content: newContent }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error);
        url = d.doc.url;
      } else if (createType === 'sheet') {
        const rows = newContent
          .split('\n')
          .filter(Boolean)
          .map((line) => line.split(',').map((c) => c.trim()));
        const res = await authFetch('/api/workspace/sheets', {
          method: 'POST',
          body: JSON.stringify({
            title: newTitle.trim(),
            rows: rows.length ? rows : [['البند', 'الحالة'], ['مشروع CalSync', 'نشط']],
          }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error);
        url = d.sheet.url;
      } else {
        const slides = newContent
          .split('\n')
          .filter(Boolean)
          .map((line) => ({ heading: line, bullets: ['تم الإنشاء من CalSync'] }));
        const res = await authFetch('/api/workspace/slides', {
          method: 'POST',
          body: JSON.stringify({
            title: newTitle.trim(),
            slides: slides.length ? slides : [{ heading: newTitle.trim(), bullets: ['ملخص تنفيذي'] }],
          }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error);
        url = d.presentation.url;
      }
      setNewTitle('');
      setNewContent('');
      setNotice(`تم الإنشاء بنجاح في Google Drive: ${url}`);
      void loadWorkspaceData(driveQuery);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'تعذر الإنشاء في Workspace');
    }
  };

  const handleSaveDraft = async () => {
    if (!emailTo.trim() || !emailSubject.trim()) return;
    try {
      const res = await authFetch('/api/workspace/gmail/draft', {
        method: 'POST',
        body: JSON.stringify({ to: emailTo, subject: emailSubject, body: emailBody }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setNotice('تم حفظ المسودة في Gmail بأمان دون إرسال.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'تعذر حفظ المسودة');
    }
  };

  const handleConfirmSendEmail = async () => {
    setConfirmSendModal(false);
    try {
      const res = await authFetch('/api/workspace/gmail/send', {
        method: 'POST',
        body: JSON.stringify({
          to: emailTo,
          subject: emailSubject,
          body: emailBody,
          confirmedByManager: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setEmailTo('');
      setEmailSubject('');
      setEmailBody('');
      setNotice('تم إرسال البريد الإلكتروني بعد موافقتك الصريحة.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'فشل إرسال البريد');
    }
  };

  return (
    <div className="space-y-6">
      {!workspaceLinked && (
        <div className="p-5 rounded-xl bg-white border border-blue-200 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-900">تسجيل وربط Google Workspace</h3>
            <p className="text-xs text-slate-600">
              لتفعيل Drive وDocs وSheets وSlides وGmail وCalendar، سجّل الدخول لـ Google Workspace من هنا أو من الإعدادات.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLinkWorkspace}
              disabled={linkingWorkspace}
              className="h-9 px-4 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-2"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{linkingWorkspace ? 'جاري الربط...' : 'ربط حساب Google Workspace'}</span>
            </button>
            {onOpenWorkspaceSettings && (
              <button
                type="button"
                onClick={onOpenWorkspaceSettings}
                className="h-9 px-3.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                فتح الإعدادات
              </button>
            )}
          </div>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-slate-900 text-white text-xs font-medium break-all">
          {notice}
        </div>
      )}

      {/* Drive Search & File Creation */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900">ملفات Google Drive (قراءة وتحليل PDF/Docs)</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadWorkspaceData(driveQuery);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={driveQuery}
                onChange={(e) => setDriveQuery(e.target.value)}
                placeholder="ابحث في Drive..."
                className="h-9 px-3 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-blue-600"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-medium inline-flex items-center gap-1"
              >
                <Search className="w-3.5 h-3.5" />
                <span>بحث</span>
              </button>
            </form>
          </div>

          {loading ? (
            <p className="text-xs text-slate-500 py-8 text-center">جاري مزامنة Google Drive...</p>
          ) : driveFiles.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              لا توجد ملفات مطابقة أو يلزم إعادة المصادقة لتحديث رمز Google Drive.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {driveFiles.map((f) => (
                <div key={f.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">{f.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">{f.mimeType}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAnalyzeFile(f)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 text-xs text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3 text-blue-600" />
                      <span>تحليل</span>
                    </button>
                    {f.webViewLink && (
                      <a
                        href={f.webViewLink}
                        target="_blank"
                        rel="noreferrer"
                        className="p-1.5 rounded-md text-slate-500 hover:text-blue-600"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {analysisResult && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                <span>تحليل الملف: {analysisResult.fileName}</span>
                <button
                  type="button"
                  onClick={() => setAnalysisResult(null)}
                  className="text-slate-500 hover:text-slate-800"
                >
                  إغلاق
                </button>
              </div>
              <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                {analysisResult.analysis}
              </p>
            </div>
          )}
        </div>

        {/* Create Docs / Sheets / Slides / Folder */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">إنشاء ملف حقيقي في Drive</h3>
          <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'doc', label: 'Docs', icon: FileText },
              { id: 'sheet', label: 'Sheets', icon: Table2 },
              { id: 'slides', label: 'Slides', icon: Presentation },
              { id: 'folder', label: 'مجلد', icon: FolderPlus },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCreateType(item.id as typeof createType)}
                  className={`py-1.5 rounded-md text-[11px] font-medium flex flex-col items-center gap-0.5 ${
                    createType === item.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
          <form onSubmit={handleCreateArtifact} className="space-y-3">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="العنوان أو اسم المجلد"
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-blue-600"
            />
            {createType !== 'folder' && (
              <textarea
                rows={4}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder={
                  createType === 'sheet'
                    ? 'صفوف CSV (مثال:\nالبند, القيمة\nالتطوير, مكتمل)'
                    : createType === 'slides'
                      ? 'عناوين الشرائح (سطر لكل شريحة)'
                      : 'محتوى المستند...'
                }
                className="w-full p-3 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-blue-600"
              />
            )}
            <button
              type="submit"
              disabled={!newTitle.trim()}
              className="w-full h-10 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50"
            >
              إنشاء وحفظ في Google Drive
            </button>
          </form>
        </div>
      </div>

      {/* Calendar, Tasks & Gmail */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Calendar & Google Tasks */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Calendar className="w-4 h-4 text-blue-600" />
            <span>Google Calendar والمهام</span>
          </div>
          <div className="space-y-2 max-h-48 overflow-y-auto divide-y divide-slate-100">
            {calendarEvents.length === 0 ? (
              <p className="text-xs text-slate-500">لا توجد مواعيد قادمة.</p>
            ) : (
              calendarEvents.map((ev) => (
                <div key={ev.id} className="pt-2 text-xs">
                  <div className="font-semibold text-slate-900">{ev.summary || 'موعد'}</div>
                  <div className="text-slate-500 font-mono-tabular">
                    {ev.start?.dateTime
                      ? new Date(ev.start.dateTime).toLocaleString('ar-EG')
                      : ev.start?.date}
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
              <span>Google Tasks ({googleTasks.length})</span>
            </div>
            <div className="space-y-1 max-h-32 overflow-y-auto text-xs text-slate-600">
              {googleTasks.slice(0, 5).map((gt) => (
                <div key={gt.id} className="truncate">
                  · {gt.title}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Gmail Inbox & Approval-Gated Sender */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Mail className="w-4 h-4 text-red-600" />
              <span>Gmail (قراءة + مسودات + إرسال بموافقة المدير)</span>
            </div>
            <span className="text-[11px] text-slate-500 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              الإرسال محمي بموافقة صريحة
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto border border-slate-100 rounded-lg p-3">
              {gmailMessages.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">لا توجد رسائل حديثة.</p>
              ) : (
                gmailMessages.map((m) => (
                  <div key={m.id} className="py-2 space-y-0.5">
                    <div className="text-xs font-bold text-slate-900 truncate">{m.subject}</div>
                    <div className="text-[11px] text-slate-500 truncate">{m.from}</div>
                    <p className="text-[11px] text-slate-600 line-clamp-2">{m.snippet}</p>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2.5">
              <input
                type="email"
                value={emailTo}
                onChange={(e) => setEmailTo(e.target.value)}
                placeholder="المستلم (البريد الإلكتروني)"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs"
              />
              <input
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                placeholder="عنوان الرسالة"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs"
              />
              <textarea
                rows={3}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                placeholder="نص البريد الإلكتروني..."
                className="w-full p-2.5 rounded-lg border border-slate-200 text-xs"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={!emailTo.trim() || !emailSubject.trim()}
                  className="flex-1 h-9 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  حفظ كمسودة
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmSendModal(true)}
                  disabled={!emailTo.trim() || !emailSubject.trim()}
                  className="flex-1 h-9 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
                >
                  طلب إرسال البريد
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Explicit Confirmation Modal before sending external email */}
      {confirmSendModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-2 text-amber-700 font-bold text-sm">
              <AlertTriangle className="w-5 h-5" />
              <span>تأكيد إرسال بريد إلكتروني خارجي</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              هل توافق على إرسال هذه الرسالة فعلياً عبر حساب Gmail الخاص بك إلى{' '}
              <strong className="font-mono-tabular text-slate-900">{emailTo}</strong> بعنوان{' '}
              <strong className="text-slate-900">"{emailSubject}"</strong>؟
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSendModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmSendEmail}
                className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
              >
                تأكيد الإرسال
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
