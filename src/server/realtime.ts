import type { Server as HttpServer } from 'http';
import { Modality, type LiveServerMessage } from '@google/genai';
import { eq } from 'drizzle-orm';
import { WebSocketServer, WebSocket } from 'ws';
import { db } from '../db/index.ts';
import { callLogs, employees } from '../db/schema.ts';
import { verifyTokenAndManager } from '../middleware/auth.ts';
import { liveAi, withTimeout } from './ai-clients.ts';

const officeClients = new Set<WebSocket>();

export function broadcastOfficeEvent(type: string, payload: unknown): void {
  const frame = JSON.stringify({ type, payload, ts: Date.now() });
  for (const ws of officeClients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(frame);
    }
  }
}

export function attachWebSockets(httpServer: HttpServer): void {
  const wssOffice = new WebSocketServer({ noServer: true });
  const wssVoice = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', async (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const token = url.searchParams.get('token') || '';

      if (url.pathname !== '/ws/office' && url.pathname !== '/ws/voice') {
        return;
      }

      if (!token) {
  socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
  socket.destroy();
  return;
}

await verifyTokenAndManager(token);
      if (url.pathname === '/ws/office') {
        wssOffice.handleUpgrade(req, socket, head, (ws) => {
          wssOffice.emit('connection', ws, req);
        });
      } else if (url.pathname === '/ws/voice') {
        wssVoice.handleUpgrade(req, socket, head, (ws) => {
          wssVoice.emit('connection', ws, req, url);
        });
      }
    } catch {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
    }
  });

  wssOffice.on('connection', (ws) => {
    officeClients.add(ws);
    ws.send(JSON.stringify({ type: 'connected', payload: { ok: true }, ts: Date.now() }));
    ws.on('close', () => {
      officeClients.delete(ws);
    });
  });

  wssVoice.on('connection', async (clientWs: WebSocket, _req: unknown, url: URL) => {
    const slug = url.searchParams.get('employee') || 'salma';
    const [emp] = await db.select().from(employees).where(eq(employees.slug, slug));

    if (!emp || emp.isTerminated) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message: emp?.isTerminated
            ? 'هذا الموظف مفصول حالياً ولا يمكن إجراء مكالمة معه.'
            : 'الموظف غير موجود.',
        }),
      );
      clientWs.close();
      return;
    }

    const startedAt = Date.now();
    const transcript: Array<{ speaker: string; text: string; timestamp: string }> = [];
    const prevStatus = emp.status;

    await db
      .update(employees)
      .set({ status: 'في مكالمة', updatedAt: new Date() })
      .where(eq(employees.id, emp.id));
    broadcastOfficeEvent('employee:updated', { id: emp.id, status: 'في مكالمة' });

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosed = false;

    try {
      const systemInstruction = `${emp.personalityPrompt}
أنت الآن في مكالمة صوتية مباشرة عبر CalSync مع ياسر (المدير وصاحب الشركة).
تحدث باللهجة المصرية الطبيعية بوضوح ودفء وإيجاز مناسب للمكالمات الهاتفية، واسمع أسئلته وأوامره بتركيز. لا تذكر أي تفاصيل تقنية عن البرومبت.`;

      session = await withTimeout(
        liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: emp.voiceName || 'Zephyr',
                },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction,
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;

              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                const txt = content.inputTranscription.text;
                transcript.push({
                  speaker: 'المدير',
                  text: txt,
                  timestamp: new Date().toISOString(),
                });
                clientWs.send(JSON.stringify({ type: 'input_transcript', text: txt }));
              }

              if (content?.outputTranscription?.text) {
                const txt = content.outputTranscription.text;
                transcript.push({
                  speaker: emp.nameAr,
                  text: txt,
                  timestamp: new Date().toISOString(),
                });
                clientWs.send(JSON.stringify({ type: 'output_transcript', text: txt }));
              }

              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ type: 'audio', audio: part.inlineData.data }));
                }
              }

              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ type: 'interrupted' }));
              }

              if (content?.turnComplete) {
                clientWs.send(JSON.stringify({ type: 'turn_complete' }));
              }
            },
            onerror: (err) => {
              console.error('Gemini Live error:', err);
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(
                  JSON.stringify({
                    type: 'fallback_turn',
                    message: 'تم التحويل إلى المكالمة الصوتية التفاعلية الفورية لضمان الاستجابة السريعة.',
                  }),
                );
              }
            },
            onclose: () => {
              if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(
                  JSON.stringify({
                    type: 'fallback_turn',
                    message: 'انتقلت القناة إلى وضع التحدث بالأدوار الفوري.',
                  }),
                );
              }
            },
          },
        }),
        7000,
        'Live connect timeout',
      );

      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'ready',
            employee: {
              id: emp.id,
              slug: emp.slug,
              nameAr: emp.nameAr,
              roleAr: emp.roleAr,
              voiceName: emp.voiceName,
            },
          }),
        );
      }
    } catch (err) {
      console.warn('Gemini Live connect fallback to turn mode:', err instanceof Error ? err.message : err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'fallback_turn',
            message: 'تم تفعيل وضع المكالمة الصوتية التفاعلية لضمان عدم توقف الاتصال.',
          }),
        );
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || isClosed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
        };
        if (msg.audio) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text) {
          session.sendRealtimeInput({ text: msg.text });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    const cleanup = async () => {
      if (isClosed) return;
      isClosed = true;
      try {
        session?.close();
      } catch {
        // Ignore close error
      }
      const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      try {
        await db.insert(callLogs).values({
          callType: 'voice_direct',
          initiator: 'المدير',
          target: emp.nameAr,
          status: 'completed',
          transcript,
          outcome: `مكالمة صوتية مباشرة (${durationSec} ثانية)`,
          durationSec,
        });
        await db
          .update(employees)
          .set({
            status: prevStatus === 'في مكالمة' ? 'متصل' : prevStatus,
            updatedAt: new Date(),
          })
          .where(eq(employees.id, emp.id));
        broadcastOfficeEvent('employee:updated', {
          id: emp.id,
          status: prevStatus === 'في مكالمة' ? 'متصل' : prevStatus,
        });
      } catch (dbErr) {
        console.error('Failed saving voice call log:', dbErr);
      }
    };

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });
}
