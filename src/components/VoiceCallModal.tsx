import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Volume2, Hand, X, Radio, Send } from 'lucide-react';
import { auth, authFetch } from '../lib/firebase';
import type { Employee } from '../types';

interface VoiceCallModalProps {
  employee: Employee | null;
  onClose: () => void;
  onCallEnded: () => void;
}

function pcmFloatToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64PcmToFloat32(b64: string): Float32Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(new ArrayBuffer(int16.length * 4));
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export const VoiceCallModal: React.FC<VoiceCallModalProps> = ({
  employee,
  onClose,
  onCallEnded,
}) => {
  const [connectionState, setConnectionState] = useState<'connecting' | 'live' | 'turn_mode' | 'error'>('connecting');
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSendingTurn, setIsSendingTurn] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [hasMic, setHasMic] = useState(true);
  const [transcripts, setTranscripts] = useState<Array<{ speaker: string; text: string }>>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recordingTurn, setRecordingTurn] = useState(false);
  const [quickText, setQuickText] = useState('');

  const isMutedRef = useRef(false);
  const connectionStateRef = useRef(connectionState);
  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    connectionStateRef.current = connectionState;
  }, [connectionState]);

  const stopPlaybackQueue = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped source
      }
    }
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    setIsSpeaking(false);
  };

  const switchToTurnMode = (welcomeText?: string) => {
    if (connectTimeoutRef.current) {
      window.clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
    wsRef.current?.close();
    wsRef.current = null;
    setConnectionState('turn_mode');
    if (welcomeText) {
      setTranscripts((prev) =>
        prev.length === 0 ? [{ speaker: employee?.nameAr || 'الموظف', text: welcomeText }] : prev,
      );
    }
  };

  useEffect(() => {
    if (!employee) return;
    let cancelled = false;
    setConnectionState('connecting');
    setErrorMsg(null);
    setTranscripts([]);

    const startCall = async () => {
      let mediaStream: MediaStream | null = null;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = mediaStream;
        setHasMic(true);
      } catch {
        // Even if mic is unavailable/blocked in browser, switch straight to text-to-voice interactive call!
        if (cancelled) return;
        setHasMic(false);
        setErrorMsg('الميكروفون غير متاح في المتصفح حالياً — يمكنك التحدث بالكتابة وسيرد عليك الموظف بصوته فوراً.');
        switchToTurnMode(`أهلاً يا ياسر! أنا ${employee.nameAr} معاك على الخط. اكتب اللي عايزه وهرد عليك بصوتي فوراً.`);
        return;
      }

      if (employee.engine !== 'gemini') {
        switchToTurnMode(
          `أهلاً يا مدير، المكالمة الصوتية جاهزة مع ${employee.nameAr}. اضغط "تحدث الآن" أو اكتب رسالتك للرد الصوتي الفوري.`,
        );
        return;
      }

      try {
        const user = auth.currentUser;
        const token = user ? await user.getIdToken().catch(() => '') : '';
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const tokenQuery = token ? `&token=${encodeURIComponent(token)}` : '';
        const ws = new WebSocket(
          `${proto}//${window.location.host}/ws/voice?employee=${encodeURIComponent(employee.slug)}${tokenQuery}`,
        );
        wsRef.current = ws;

        // Guarantee we NEVER spin on 'connecting' past 6 seconds
        connectTimeoutRef.current = window.setTimeout(() => {
          if (!cancelled && connectionStateRef.current === 'connecting') {
            switchToTurnMode(
              `أهلاً يا ياسر! تم تفعيل وضع المكالمة التفاعلية الفورية مع ${employee.nameAr}. اضغط "تحدث الآن" أو اكتب سؤالك.`,
            );
          }
        }, 6000);

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;
        void inputCtx.resume();
        void outputCtx.resume();

        const source = inputCtx.createMediaStreamSource(mediaStream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        source.connect(processor);
        processor.connect(inputCtx.destination);

        processor.onaudioprocess = (e) => {
          const channel = e.inputBuffer.getChannelData(0);
          let peak = 0;
          for (let i = 0; i < channel.length; i++) {
            const abs = Math.abs(channel[i]);
            if (abs > peak) peak = abs;
          }
          setMicLevel(isMutedRef.current ? 0 : Math.min(100, Math.round(peak * 220)));

          if (isMutedRef.current || ws.readyState !== WebSocket.OPEN) return;
          const b64 = pcmFloatToBase64(channel);
          ws.send(JSON.stringify({ audio: b64 }));
        };

        ws.onmessage = (ev) => {
          const msg = JSON.parse(ev.data) as {
            type: string;
            audio?: string;
            text?: string;
            message?: string;
          };

          if (msg.type === 'ready') {
            if (connectTimeoutRef.current) {
              window.clearTimeout(connectTimeoutRef.current);
              connectTimeoutRef.current = null;
            }
            setConnectionState('live');
            setTranscripts((prev) =>
              prev.length === 0
                ? [{ speaker: employee.nameAr, text: `أهلاً يا ياسر، أنا معاك على الخط مباشرة. اتفضل.` }]
                : prev,
            );
          } else if (msg.type === 'fallback_turn') {
            switchToTurnMode(
              `أهلاً يا ياسر، أنا ${employee.nameAr} معاك الآن. اضغط "تحدث الآن" وتكلم أو اكتب رسالتك وهرد عليك بصوتي.`,
            );
          } else if (msg.type === 'audio' && msg.audio && outputCtxRef.current) {
            const ctx = outputCtxRef.current;
            void ctx.resume();
            const samples = base64PcmToFloat32(msg.audio);
            const buffer = ctx.createBuffer(1, samples.length, 24000);
            buffer.copyToChannel(samples, 0);

            const bufSource = ctx.createBufferSource();
            bufSource.buffer = buffer;
            bufSource.connect(ctx.destination);

            const startAt = Math.max(ctx.currentTime, nextStartTimeRef.current);
            bufSource.start(startAt);
            nextStartTimeRef.current = startAt + buffer.duration;
            activeSourcesRef.current.push(bufSource);
            setIsSpeaking(true);

            bufSource.onended = () => {
              activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== bufSource);
              if (activeSourcesRef.current.length === 0) {
                setIsSpeaking(false);
              }
            };
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
          } else if (msg.type === 'input_transcript' && msg.text) {
            setTranscripts((prev) => [...prev, { speaker: 'ياسر (المدير)', text: msg.text! }]);
          } else if (msg.type === 'output_transcript' && msg.text) {
            setTranscripts((prev) => [...prev, { speaker: employee.nameAr, text: msg.text! }]);
          } else if (msg.type === 'error') {
            switchToTurnMode(msg.message || `تم تحويل المكالمة إلى وضع التحدث الفوري مع ${employee.nameAr}.`);
          }
        };

        ws.onerror = () => {
          if (!cancelled) {
            switchToTurnMode(`تم تفعيل وضع التحدث بالأدوار مع ${employee.nameAr}.`);
          }
        };

        ws.onclose = () => {
          if (!cancelled && connectionStateRef.current === 'connecting') {
            switchToTurnMode(`تم تفعيل وضع التحدث بالأدوار مع ${employee.nameAr}.`);
          }
        };
      } catch (err) {
        if (!cancelled) {
          switchToTurnMode(
            err instanceof Error
              ? err.message
              : `تم تحويل المكالمة لوضع التحدث الفوري مع ${employee.nameAr}.`,
          );
        }
      }
    };

    void startCall();

    return () => {
      cancelled = true;
      if (connectTimeoutRef.current) window.clearTimeout(connectTimeoutRef.current);
      stopPlaybackQueue();
      wsRef.current?.close();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      void inputCtxRef.current?.close();
      void outputCtxRef.current?.close();
    };
  }, [employee?.id]);

  if (!employee) return null;

  const sendVoiceTurnPayload = async (payload: { audioBase64?: string; mimeType?: string; text?: string }) => {
    setIsSendingTurn(true);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/calls/voice-turn', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: employee.id,
          ...payload,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر الرد الصوتي');

      setTranscripts((prev) => [
        ...prev,
        { speaker: 'ياسر (المدير)', text: data.userTranscript },
        { speaker: employee.nameAr, text: data.replyText },
      ]);

      if (data.audioBase64) {
        const audio = new Audio(
          `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`,
        );
        audioElRef.current = audio;
        setIsSpeaking(true);
        audio.onended = () => setIsSpeaking(false);
        await audio.play().catch(() => setIsSpeaking(false));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل الدور الصوتي');
    } finally {
      setIsSendingTurn(false);
    }
  };

  const handleTurnRecordToggle = async () => {
    if (!streamRef.current) return;
    if (recordingTurn && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecordingTurn(false);
      return;
    }

    stopPlaybackQueue();
    const chunks: BlobPart[] = [];
    const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
    const recorder = preferredMime
      ? new MediaRecorder(streamRef.current, { mimeType: preferredMime })
      : new MediaRecorder(streamRef.current);
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = () => {
      const actualMime = recorder.mimeType || preferredMime || 'audio/webm';
      const blob = new Blob(chunks, { type: actualMime });
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = String(reader.result || '').split(',')[1];
        if (!base64) return;
        await sendVoiceTurnPayload({ audioBase64: base64, mimeType: actualMime.split(';')[0] });
      };
      reader.readAsDataURL(blob);
    };

    recorder.start();
    setRecordingTurn(true);
  };

  const handleQuickTextSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = quickText.trim();
    if (!txt || isSendingTurn) return;
    setQuickText('');
    if (connectionState === 'live' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ text: txt }));
      setTranscripts((prev) => [...prev, { speaker: 'ياسر (المدير)', text: txt }]);
      return;
    }
    await sendVoiceTurnPayload({ text: txt });
  };

  const handleEndCall = () => {
    if (connectTimeoutRef.current) window.clearTimeout(connectTimeoutRef.current);
    stopPlaybackQueue();
    wsRef.current?.close();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    onCallEnded();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xl">
        {/* Top bar */}
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <Radio className={`w-4 h-4 ${connectionState === 'connecting' ? 'text-amber-500 animate-pulse' : 'text-emerald-600'}`} />
            <span>
              {connectionState === 'live'
                ? 'مكالمة صوتية مباشرة · Live'
                : connectionState === 'turn_mode'
                  ? 'مكالمة صوتية تفاعلية جاهزة'
                  : 'جاري ربط القناة الصوتية...'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleEndCall}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Animated Employee Avatar */}
        <div className="p-6 text-center space-y-4 bg-slate-50">
          <div className="relative inline-flex items-center justify-center">
            <div
              className={`w-24 h-24 rounded-full overflow-hidden border-4 transition-transform duration-200 ${
                isSpeaking
                  ? 'border-blue-600 scale-105 ring-8 ring-blue-600/15'
                  : 'border-white shadow-md'
              }`}
            >
              <img
                src={employee.avatarUrl}
                alt={employee.nameAr}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div>
            <h3 className="text-lg font-bold text-slate-900">{employee.nameAr}</h3>
            <p className="text-xs text-slate-500">
              {employee.roleAr} ·{' '}
              {isSendingTurn
                ? 'يفكر ويجهز الرد الصوتي...'
                : isSpeaking
                  ? 'يتحدث الآن...'
                  : 'جاهز للاستماع'}
            </p>
          </div>

          {/* Microphone Level Indicator */}
          {hasMic && (
            <div className="max-w-xs mx-auto space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>مستوى الميكروفون</span>
                <span className="font-mono-tabular">
                  {recordingTurn ? 'يسجل صوتك الآن...' : isMuted ? 'مكتوم' : `${micLevel}%`}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full transition-all duration-100 ${recordingTurn ? 'bg-amber-500 w-full animate-pulse' : 'bg-emerald-600'}`}
                  style={recordingTurn ? undefined : { width: `${micLevel}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Live Transcript Stream */}
        <div className="max-h-40 overflow-y-auto px-4 py-3 border-t border-slate-100 space-y-2 text-xs bg-white">
          {transcripts.length === 0 ? (
            <p className="text-center text-slate-400">
              {connectionState === 'connecting'
                ? 'جاري تجهيز الخط خلال ثوانٍ...'
                : 'تحدث باللهجة المصرية أو اكتب سؤالك وسيتم الرد بالصوت.'}
            </p>
          ) : (
            transcripts.slice(-6).map((t, idx) => (
              <div key={idx} className="leading-relaxed">
                <span className="font-bold text-slate-900">{t.speaker}: </span>
                <span className="text-slate-700">{t.text}</span>
              </div>
            ))
          )}
        </div>

        {/* Quick voice-reply text input (works always even if mic blocked) */}
        <form onSubmit={handleQuickTextSend} className="px-4 py-2.5 border-t border-slate-100 bg-white flex gap-2">
          <input
            type="text"
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            placeholder="أو اكتب هنا ليسمعك ويرد بالصوت فوراً..."
            className="flex-1 h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:border-blue-600 focus:bg-white"
          />
          <button
            type="submit"
            disabled={!quickText.trim() || isSendingTurn}
            className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-medium disabled:opacity-40 inline-flex items-center gap-1"
          >
            <Send className="w-3.5 h-3.5" />
            <span>إرسال</span>
          </button>
        </form>

        {/* Call Controls */}
        <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-center gap-2.5">
          {connectionState === 'turn_mode' ? (
            hasMic && (
              <button
                type="button"
                onClick={handleTurnRecordToggle}
                disabled={isSendingTurn}
                className={`px-4 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50 ${
                  recordingTurn
                    ? 'bg-amber-600 text-white hover:bg-amber-700'
                    : 'bg-blue-600 text-white hover:bg-blue-700'
                }`}
              >
                <Mic className="w-4 h-4" />
                <span>{recordingTurn ? 'إيقاف وإرسال الصوت' : isSendingTurn ? 'جاري الرد...' : 'اضغط للتحدث'}</span>
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              className={`px-4 py-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
                isMuted
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{isMuted ? 'إلغاء الكتم' : 'كتم الميكروفون'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={stopPlaybackQueue}
            disabled={!isSpeaking}
            className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1.5"
          >
            <Hand className="w-4 h-4" />
            <span>مقاطعة</span>
          </button>

          <button
            type="button"
            onClick={handleEndCall}
            className="px-4 py-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 inline-flex items-center gap-2"
          >
            <PhoneOff className="w-4 h-4" />
            <span>إنهاء المكالمة</span>
          </button>
        </div>

        <div className="px-5 py-2 bg-white border-t border-slate-100 text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
          <Volume2 className="w-3.5 h-3.5" />
          <span>مكالمة صوتية حقيقية مع حفظ تلقائي في سجل المكالمات</span>
        </div>
      </div>
    </div>
  );
};
