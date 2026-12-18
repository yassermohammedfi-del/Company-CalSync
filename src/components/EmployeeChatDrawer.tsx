import React, { useEffect, useRef, useState } from 'react';
import { X, Send, Volume2, VolumeX, Phone, Loader2 } from 'lucide-react';
import { authFetch } from '../lib/firebase';
import type { ChatMessage, Employee } from '../types';

interface EmployeeChatDrawerProps {
  employee: Employee | null;
  onClose: () => void;
  onSwitchToVoiceCall: (emp: Employee) => void;
  onDataChanged: () => void;
}

export const EmployeeChatDrawer: React.FC<EmployeeChatDrawerProps> = ({
  employee,
  onClose,
  onSwitchToVoiceCall,
  onDataChanged,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState('');
  const [withAudio, setWithAudio] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!employee) return;
    let active = true;
    setLoading(true);
    setError(null);
    authFetch(`/api/employees/${employee.id}/messages`)
      .then((r) => r.json())
      .then((data) => {
        if (active) setMessages(data.messages ?? []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'تعذر تحميل المحادثة');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [employee?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  if (!employee) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;

    setSending(true);
    setError(null);
    setInput('');

    try {
      const res = await authFetch(`/api/employees/${employee.id}/chat`, {
        method: 'POST',
        body: JSON.stringify({ content: text, withAudio }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذر إرسال الرسالة');
      }
      setMessages((prev) => [...prev, data.userMessage, data.replyMessage]);
      if (data.audio?.audioBase64) {
        const audio = new Audio(
          `data:${data.audio.mimeType || 'audio/wav'};base64,${data.audio.audioBase64}`,
        );
        void audio.play();
      }
      if (data.agentCall) {
        onDataChanged();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء الإرسال');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/35 flex justify-end">
      <div className="w-full max-w-md bg-white h-full border-r border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={employee.avatarUrl}
              alt={employee.nameAr}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
            />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">{employee.nameAr}</h3>
              <p className="text-xs text-slate-500 truncate">
                {employee.roleAr} · {employee.engine.toUpperCase()}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setWithAudio((v) => !v)}
              title={withAudio ? 'إيقاف الرد الصوتي' : 'تفعيل الرد الصوتي'}
              className={`p-2 rounded-lg border text-xs transition-colors ${
                withAudio
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {withAudio ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => onSwitchToVoiceCall(employee)}
              title="مكالمة صوتية مباشرة"
              className="p-2 rounded-lg border border-slate-200 text-emerald-700 hover:bg-emerald-50 transition-colors"
            >
              <Phone className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50">
          {loading ? (
            <div className="text-center text-xs text-slate-500 py-10">
              جاري تحميل المحادثة...
            </div>
          ) : messages.length === 0 ? (
            <div className="text-center text-xs text-slate-500 py-10 space-y-1">
              <p className="font-medium text-slate-700">ابدأ محادثة خاصة مع {employee.nameAr}</p>
              <p>يحتفظ {employee.nameAr} بذاكرة مستمرة لتعليماتك ومهامه السابقة.</p>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.sender === 'manager' ? 'justify-start' : 'justify-end'}`}
              >
                <div
                  className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    m.sender === 'manager'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-800'
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))
          )}
          {sending && (
            <div className="flex justify-end">
              <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-500 inline-flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{employee.nameAr} يكتب الرد...</span>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {error && (
          <div className="px-4 py-2 bg-red-50 border-t border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Composer */}
        <form onSubmit={handleSend} className="p-3 border-t border-slate-200 bg-white flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`تحدث مع ${employee.nameAr}...`}
            disabled={employee.isTerminated || sending}
            className="flex-1 h-10 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-blue-600"
          />
          <button
            type="submit"
            disabled={!input.trim() || sending || employee.isTerminated}
            className="h-10 px-4 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>إرسال</span>
          </button>
        </form>
      </div>
    </div>
  );
};
