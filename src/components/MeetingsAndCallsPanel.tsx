import React, { useState } from 'react';
import {
  Video,
  Users,
  PhoneForwarded,
  ExternalLink,
  FileText,
  Volume2,
  Info,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import type { CallLog, Employee, MeetingItem } from '../types';

interface MeetingsAndCallsPanelProps {
  employees: Employee[];
  meetings: MeetingItem[];
  callLogs: CallLog[];
  initialInvitee?: Employee | null;
  onRefresh: () => void;
}

export const MeetingsAndCallsPanel: React.FC<MeetingsAndCallsPanelProps> = ({
  employees,
  meetings,
  callLogs,
  initialInvitee,
  onRefresh,
}) => {
  const [internalTopic, setInternalTopic] = useState('');
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>(
    initialInvitee ? ['salma', initialInvitee.slug] : ['salma', 'mohamed', 'laila', 'omar'],
  );
  const [meetingOutput, setMeetingOutput] = useState<
    Array<{ employeeName: string; roleAr: string; text: string }>
  >([]);
  const [runningInternal, setRunningInternal] = useState(false);

  // Google Meet Form
  const [meetTitle, setMeetTitle] = useState('اجتماع متابعة مشاريع CalSync');
  const [meetDate, setMeetDate] = useState(() =>
    new Date(Date.now() + 30 * 60 * 1000).toISOString().slice(0, 16),
  );
  const [meetInvitees, setMeetInvitees] = useState('');
  const [creatingMeet, setCreatingMeet] = useState(false);

  // Agent-to-Agent Call Form
  const [callerSlug, setCallerSlug] = useState('salma');
  const [calleeSlug, setCalleeSlug] = useState(initialInvitee?.slug || 'mohamed');
  const [callPurpose, setCallPurpose] = useState('احضر إلى المكتب لمراجعة المشروع الجديد');
  const [moveTarget, setMoveTarget] = useState(true);
  const [runningCall, setRunningCall] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const toggleSlug = (slug: string) => {
    setSelectedSlugs((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
  };

  const handleStartInternalMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!internalTopic.trim() || runningInternal) return;
    setRunningInternal(true);
    setStatusNotice(null);
    try {
      const res = await authFetch('/api/meetings/internal', {
        method: 'POST',
        body: JSON.stringify({
          topic: internalTopic.trim(),
          participants: Array.from(new Set(selectedSlugs)),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر عقد الاجتماع');
      setMeetingOutput(data.responses ?? []);
      setInternalTopic('');
      onRefresh();
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'فشل عقد الاجتماع');
    } finally {
      setRunningInternal(false);
    }
  };

  const handleCreateGoogleMeet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetTitle.trim() || creatingMeet) return;
    setCreatingMeet(true);
    setStatusNotice(null);
    try {
      const res = await authFetch('/api/meetings/google-meet', {
        method: 'POST',
        body: JSON.stringify({
          title: meetTitle.trim(),
          scheduledAt: new Date(meetDate).toISOString(),
          invitees: meetInvitees
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إنشاء اجتماع Google Meet');
      setStatusNotice(`تم إنشاء اجتماع Google Meet بنجاح: ${data.meeting.meetUri}`);
      onRefresh();
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'تعذر إنشاء Google Meet');
    } finally {
      setCreatingMeet(false);
    }
  };

  const handleExtractMeetSummary = async (meetingId: number) => {
    setStatusNotice(null);
    try {
      const res = await authFetch(`/api/meetings/${meetingId}/summary`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر استخراج الملخص');
      setStatusNotice('تم استخراج ملخص الاجتماع وحفظه.');
      onRefresh();
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'تعذر استخراج الملخص');
    }
  };

  const handleAgentCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (callerSlug === calleeSlug || runningCall) return;
    setRunningCall(true);
    setStatusNotice(null);
    try {
      const res = await authFetch('/api/calls/agent-to-agent', {
        method: 'POST',
        body: JSON.stringify({
          initiatorSlug: callerSlug,
          targetSlug: calleeSlug,
          purpose: callPurpose,
          moveTargetToManagerOffice: moveTarget,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل الاتصال الداخلي');
      if (data.audio?.audioBase64) {
        const audio = new Audio(
          `data:${data.audio.mimeType || 'audio/wav'};base64,${data.audio.audioBase64}`,
        );
        void audio.play();
      }
      setStatusNotice(data.call.outcome);
      onRefresh();
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'فشل الاتصال الداخلي');
    } finally {
      setRunningCall(false);
    }
  };

  return (
    <div className="space-y-6">
      {statusNotice && (
        <div className="p-3.5 rounded-xl bg-slate-900 text-white text-xs font-medium">
          {statusNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* 1. Internal Group Meeting inside CalSync */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Users className="w-4 h-4 text-blue-600" />
            <span>اجتماع جماعي داخل CalSync</span>
          </div>
          <form onSubmit={handleStartInternalMeeting} className="space-y-3">
            <input
              type="text"
              value={internalTopic}
              onChange={(e) => setInternalTopic(e.target.value)}
              placeholder="موضوع الاجتماع (مثال: خطة إطلاق المنتج)"
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-blue-600"
            />
            <div className="flex flex-wrap gap-2">
              {employees
                .filter((e) => !e.isTerminated)
                .map((e) => (
                  <button
                    key={e.slug}
                    type="button"
                    onClick={() => toggleSlug(e.slug)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                      selectedSlugs.includes(e.slug)
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {e.nameAr}
                  </button>
                ))}
            </div>
            <button
              type="submit"
              disabled={!internalTopic.trim() || runningInternal}
              className="w-full h-10 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50"
            >
              {runningInternal ? 'جاري عقد الاجتماع في القاعة...' : 'بدء الاجتماع الجماعي'}
            </button>
          </form>

          {meetingOutput.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-2.5 max-h-64 overflow-y-auto">
              {meetingOutput.map((r, i) => (
                <div key={i} className="text-xs bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                  <div className="font-bold text-slate-900">
                    {r.employeeName} · <span className="font-normal text-slate-500">{r.roleAr}</span>
                  </div>
                  <p className="text-slate-700 mt-1 leading-relaxed">{r.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 2. Real Google Meet Creator */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Video className="w-4 h-4 text-emerald-600" />
            <span>إنشاء اجتماع Google Meet حقيقي</span>
          </div>
          <form onSubmit={handleCreateGoogleMeet} className="space-y-3">
            <input
              type="text"
              value={meetTitle}
              onChange={(e) => setMeetTitle(e.target.value)}
              placeholder="عنوان الاجتماع"
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-blue-600"
            />
            <input
              type="datetime-local"
              value={meetDate}
              onChange={(e) => setMeetDate(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono-tabular focus:outline-none focus:border-blue-600"
            />
            <input
              type="text"
              value={meetInvitees}
              onChange={(e) => setMeetInvitees(e.target.value)}
              placeholder="إيميلات المدعوين (اختياري، مفصولة بفاصلة)"
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={creatingMeet}
              className="w-full h-10 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
            >
              {creatingMeet ? 'جاري إنشاء غرفة Meet...' : 'إنشاء رابط Google Meet وحفظه بالتقويم'}
            </button>
          </form>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <span>
              ميزة الانضمام الصوتي المباشر لوكلاء AI كمشاركين خارجيين داخل مكالمة Google Meet غير متاحة عبر واجهة Meet API القياسية وتتطلب Media APIs خاصة للمؤسسات، لذا يتم عقد المكالمات الصوتية الحية مع الموظفين مباشرة داخل CalSync.
            </span>
          </div>
        </div>

        {/* 3. Agent-to-Agent Internal Call */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <PhoneForwarded className="w-4 h-4 text-violet-600" />
            <span>اتصال داخلي بين الموظفين (Agent-to-Agent)</span>
          </div>
          <form onSubmit={handleAgentCall} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={callerSlug}
                onChange={(e) => setCallerSlug(e.target.value)}
                className="h-10 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
              >
                {employees.filter((e) => !e.isTerminated).map((e) => (
                  <option key={e.slug} value={e.slug}>
                    المتصل: {e.nameAr}
                  </option>
                ))}
              </select>
              <select
                value={calleeSlug}
                onChange={(e) => setCalleeSlug(e.target.value)}
                className="h-10 px-2.5 rounded-lg border border-slate-200 text-xs bg-white"
              >
                {employees.filter((e) => !e.isTerminated).map((e) => (
                  <option key={e.slug} value={e.slug}>
                    المستقبل: {e.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={callPurpose}
              onChange={(e) => setCallPurpose(e.target.value)}
              placeholder="موضوع الاتصال الداخلي..."
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-blue-600"
            />
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={moveTarget}
                onChange={(e) => setMoveTarget(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>تحريك الموظف المستقبل إلى المكتب بعد المكالمة</span>
            </label>
            <button
              type="submit"
              disabled={runningCall || callerSlug === calleeSlug}
              className="w-full h-10 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              <Volume2 className="w-4 h-4" />
              <span>{runningCall ? 'جاري إجراء الاتصال بالصوت...' : 'تنفيذ الاتصال الداخلي'}</span>
            </button>
          </form>
        </div>
      </div>

      {/* Saved Meetings & Call Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">سجل الاجتماعات</h3>
          {meetings.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">لا توجد اجتماعات مسجلة بعد.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {meetings.map((m) => (
                <div key={m.id} className="py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-slate-900">{m.title}</div>
                    <span className="text-xs text-slate-500 font-mono-tabular">
                      {new Date(m.scheduledAt).toLocaleString('ar-EG')}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {m.meetingType === 'google_meet' ? 'Google Meet' : 'اجتماع CalSync'} · المدعوون: {m.invitees.join('، ') || 'الفريق'}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {m.meetUri && (
                      <a
                        href={m.meetUri}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>فتح Google Meet</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleExtractMeetSummary(m.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>استخراج ملخص الاجتماع</span>
                    </button>
                  </div>
                  {m.summary && (
                    <pre className="mt-2 p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-xs text-slate-700 whitespace-pre-wrap font-sans">
                      {m.summary}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">سجل المكالمات والاتصالات الداخلية</h3>
          {callLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">لا توجد مكالمات مسجلة بعد.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
              {callLogs.map((c) => (
                <div key={c.id} className="py-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-900">
                      {c.initiator} ← {c.target}
                    </span>
                    <span className="text-slate-500 font-mono-tabular">
                      {c.callType === 'agent_to_agent' ? 'داخلي' : 'صوتي مباشر'} · {c.durationSec}ث
                    </span>
                  </div>
                  {c.outcome && <p className="text-xs text-slate-600">{c.outcome}</p>}
                  {c.transcript?.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 space-y-1 text-xs">
                      {c.transcript.map((line, idx) => (
                        <div key={idx}>
                          <strong className="text-slate-800">{line.speaker}: </strong>
                          <span className="text-slate-600">{line.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
