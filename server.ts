import crypto from 'crypto';
import http from 'http';
import path from 'path';
import dotenv from 'dotenv';
import express from 'express';
import { desc, eq } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import {
  attendanceLogs,
  auditLogs,
  callLogs,
  companySettings,
  employees,
  leaveRequests,
  meetings,
  memories,
  messages,
  notifications,
  tasks,
  taskSteps,
  users,
} from './src/db/schema.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  ai,
  runEmployeeInference,
  synthesizeSpeech,
  transcribeAudio,
  type EngineProvider,
} from './src/server/ai-clients.ts';
import {
  addMemory,
  createAndRouteDailyTask,
  createNotification,
  executeAgentToAgentCall,
  executeTaskById,
  getProviderKeys,
  logAudit,
  moveEmployeeToZone,
  processNaturalCommand,
  searchSemanticMemories,
  setSessionWorkspaceToken,
  simulateVirtualShiftEvent,
  startBackgroundEngine,
} from './src/server/engine.ts';
import { attachWebSockets, broadcastOfficeEvent } from './src/server/realtime.ts';
import { ensureCompanySeeded, OFFICE_ZONES } from './src/server/seed.ts';
import * as workspace from './src/server/workspace.ts';

dotenv.config();

const PORT = 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'CalSync' });
  });

  // Bootstrap full company state for authenticated owner
  app.get('/api/bootstrap', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (req.workspaceToken) setSessionWorkspaceToken(req.workspaceToken);

      const uid = req.user!.uid;
      const email = req.user!.email || '';
      const name = req.user!.name || 'المدير';

      await db
        .insert(users)
        .values({ uid, email, name })
        .onConflictDoUpdate({ target: users.uid, set: { email, name } });

      await ensureCompanySeeded();

      const [
        empList,
        taskList,
        notifList,
        meetingList,
        callList,
        attList,
        leaveList,
        auditList,
        settingsList,
        memoryList,
      ] = await Promise.all([
        db.select().from(employees).orderBy(employees.id),
        db.select().from(tasks).orderBy(desc(tasks.createdAt)).limit(60),
        db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(40),
        db.select().from(meetings).orderBy(desc(meetings.createdAt)).limit(30),
        db.select().from(callLogs).orderBy(desc(callLogs.createdAt)).limit(30),
        db.select().from(attendanceLogs).orderBy(desc(attendanceLogs.createdAt)).limit(60),
        db.select().from(leaveRequests).orderBy(desc(leaveRequests.createdAt)).limit(30),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(50),
        db.select().from(companySettings),
        db.select().from(memories).orderBy(desc(memories.createdAt)).limit(50),
      ]);

      const settingsMap: Record<string, unknown> = {};
      for (const s of settingsList) {
        if (s.key === 'provider_keys') {
          const pk = s.value as Record<string, string>;
          settingsMap['provider_keys_status'] = {
            nvidia: Boolean(pk.nvidia || process.env['NVIDIA_API_KEY']),
            groq: Boolean(pk.groq || process.env['GROQ_API_KEY']),
            openrouter: Boolean(pk.openrouter || process.env['OPENROUTER_API_KEY']),
            gemini: Boolean(process.env['GEMINI_API_KEY']),
          };
        } else {
          settingsMap[s.key] = s.value;
        }
      }

      res.json({
        employees: empList,
        tasks: taskList,
        notifications: notifList,
        meetings: meetingList,
        callLogs: callList,
        attendanceLogs: attList,
        leaveRequests: leaveList,
        auditLogs: auditList,
        memories: memoryList.map(({ embedding: _emb, ...rest }) => rest),
        settings: settingsMap,
      });
    } catch (error) {
      console.error('Bootstrap error:', error);
      res.status(500).json({ error: 'تعذر تحميل بيانات الشركة من قاعدة البيانات.' });
    }
  });

  // Natural Language Command Center
  app.post('/api/commands', requireAuth, async (req: AuthRequest, res) => {
    try {
      const command = String(req.body?.command || '').trim();
      if (!command) {
        res.status(400).json({ error: 'يرجى كتابة الأمر المطلوب.' });
        return;
      }
      const result = await processNaturalCommand(command, req.workspaceToken);
      res.json(result);
    } catch (error) {
      console.error('Command error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر تنفيذ الأمر.',
      });
    }
  });

  // Employee profile & isolated memory
  app.get('/api/employees/:id/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const [emp] = await db.select().from(employees).where(eq(employees.id, id));
      if (!emp) {
        res.status(404).json({ error: 'الموظف غير موجود.' });
        return;
      }
      const [empTasks, empAttendance, empLeaves, empMemories] = await Promise.all([
        db.select().from(tasks).where(eq(tasks.assignedEmployeeId, id)).orderBy(desc(tasks.createdAt)),
        db.select().from(attendanceLogs).where(eq(attendanceLogs.employeeId, id)).orderBy(desc(attendanceLogs.createdAt)).limit(20),
        db.select().from(leaveRequests).where(eq(leaveRequests.employeeId, id)).orderBy(desc(leaveRequests.createdAt)).limit(10),
        db.select().from(memories).where(eq(memories.employeeId, id)).orderBy(desc(memories.createdAt)).limit(20),
      ]);
      res.json({
        employee: emp,
        tasks: empTasks,
        attendance: empAttendance,
        leaves: empLeaves,
        memories: empMemories.map(({ embedding: _e, ...m }) => m),
      });
    } catch (error) {
      console.error('Profile error:', error);
      res.status(500).json({ error: 'تعذر تحميل ملف الموظف.' });
    }
  });

  // HR & Payroll & Model Management
  app.patch('/api/employees/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const [current] = await db.select().from(employees).where(eq(employees.id, id));
      if (!current) {
        res.status(404).json({ error: 'الموظف غير موجود.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const patch: Partial<typeof employees.$inferInsert> = { updatedAt: new Date() };
      let reactionNote = '';

      if (typeof body['salary'] === 'number' && body['salary'] >= 0) {
        const nextSalary = Math.round(body['salary']);
        if (nextSalary > current.salary) {
          reactionNote = `${current.nameAr}: شكراً جزيلاً يا مدير على زيادة الراتب! سعيد جداً بتقديرك وسأبذل أقصى مجهود.`;
        } else if (nextSalary < current.salary) {
          reactionNote = `${current.nameAr}: أتفهم قرارك الإداري بخصوص تعديل الراتب يا مدير، وسأحرص على تحسين الأداء بشكل واضح.`;
        }
        patch.salary = nextSalary;
      }

      if (typeof body['bonusAmount'] === 'number' && body['bonusAmount'] > 0) {
        patch.achievementsCount = current.achievementsCount + 1;
        reactionNote = `${current.nameAr}: متشكر جداً على المكافأة (${body['bonusAmount']} ج.م)! دفعة معنوية كبيرة ليا.`;
      }

      if (typeof body['rating'] === 'number') {
        patch.rating = Math.min(5, Math.max(1, Number(body['rating'])));
      }
      if (typeof body['roleAr'] === 'string' && body['roleAr'].trim()) {
        patch.roleAr = body['roleAr'].trim();
      }
      if (typeof body['role'] === 'string' && body['role'].trim()) {
        patch.role = body['role'].trim();
      }
      if (typeof body['engine'] === 'string') {
        patch.engine = body['engine'];
      }
      if (typeof body['modelName'] === 'string' && body['modelName'].trim()) {
        patch.modelName = body['modelName'].trim();
      }
      if (typeof body['voiceName'] === 'string' && body['voiceName'].trim()) {
        patch.voiceName = body['voiceName'].trim();
      }
      if (typeof body['canAccessWorkspace'] === 'boolean') {
        patch.canAccessWorkspace = body['canAccessWorkspace'];
      }
      if (typeof body['workStartHour'] === 'number') {
        patch.workStartHour = body['workStartHour'];
      }
      if (typeof body['workEndHour'] === 'number') {
        patch.workEndHour = body['workEndHour'];
      }

      if (typeof body['isTerminated'] === 'boolean') {
        patch.isTerminated = body['isTerminated'];
        if (body['isTerminated']) {
          patch.status = 'خارج الشركة';
          patch.attendanceStatus = 'خارج الشركة';
          patch.canAccessWorkspace = false;
          patch.targetX = OFFICE_ZONES.outside.x;
          patch.targetY = OFFICE_ZONES.outside.y;
          patch.locationZone = 'outside';
          await db
            .update(tasks)
            .set({ status: 'paused', updatedAt: new Date() })
            .where(eq(tasks.assignedEmployeeId, id));
        } else {
          const deskZone = `desk_${current.slug}` as keyof typeof OFFICE_ZONES;
          patch.status = 'متصل';
          patch.attendanceStatus = 'حاضر';
          patch.canAccessWorkspace = true;
          patch.targetX = OFFICE_ZONES[deskZone]?.x ?? 50;
          patch.targetY = OFFICE_ZONES[deskZone]?.y ?? 66;
          patch.locationZone = deskZone;
        }
      }

      const [updated] = await db
        .update(employees)
        .set(patch)
        .where(eq(employees.id, id))
        .returning();

      if (reactionNote) {
        await db.insert(messages).values({
          channelType: 'direct',
          employeeId: id,
          sender: 'employee',
          content: reactionNote,
        });
        await createNotification({
          employeeId: id,
          type: 'hr_reaction',
          title: `رد ${current.nameAr}`,
          body: reactionNote,
        });
      }

      await logAudit('المدير', 'update_employee_hr', 'employee', id, body);
      broadcastOfficeEvent('employee:updated', updated);
      res.json({ employee: updated, reactionNote });
    } catch (error) {
      console.error('Update employee error:', error);
      res.status(500).json({ error: 'تعذر تحديث بيانات الموظف.' });
    }
  });

  // Direct Private Chat with AI Employee
  app.get('/api/employees/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const rows = await db
        .select()
        .from(messages)
        .where(eq(messages.employeeId, id))
        .orderBy(messages.createdAt)
        .limit(80);
      res.json({ messages: rows });
    } catch (error) {
      console.error('Messages error:', error);
      res.status(500).json({ error: 'تعذر تحميل سجل المحادثة.' });
    }
  });

  app.post('/api/employees/:id/chat', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (req.workspaceToken) setSessionWorkspaceToken(req.workspaceToken);

      const id = Number(req.params['id']);
      const content = String(req.body?.content || '').trim();
      const withAudio = Boolean(req.body?.withAudio);
      if (!content) {
        res.status(400).json({ error: 'الرسالة فارغة.' });
        return;
      }

      const [emp] = await db.select().from(employees).where(eq(employees.id, id));
      if (!emp) {
        res.status(404).json({ error: 'الموظف غير موجود.' });
        return;
      }
      if (emp.isTerminated) {
        res.status(400).json({ error: 'هذا الموظف مفصول حالياً ولا يمكن مراسلته.' });
        return;
      }

      const [userMsg] = await db
        .insert(messages)
        .values({
          channelType: 'direct',
          employeeId: id,
          sender: 'manager',
          content,
        })
        .returning();

      // Check if message contains an operational command (e.g. Salma calling Mohamed or creating a task)
      if (
        emp.slug === 'salma' &&
        (/اتصل|اتصلي|كلم|كلمي/.test(content) && /محمد|ليلى|عمر/.test(content))
      ) {
        const targetSlug = content.includes('ليلى')
          ? 'laila'
          : content.includes('عمر')
            ? 'omar'
            : 'mohamed';
        const callResult = await executeAgentToAgentCall({
          initiatorSlug: 'salma',
          targetSlug,
          purpose: content,
          moveTargetToManagerOffice: /مكتب|تعال|احضر|ييجي/.test(content),
          generateAudio: true,
        });
        const replyText = `حاضر يا حبيبي، اتصلت بـ ${callResult.call.target} فوراً وده ملخص المكالمة: "${callResult.call.transcript[1]?.text || callResult.call.outcome}". ${callResult.call.outcome}.`;
        const [botMsg] = await db
          .insert(messages)
          .values({
            channelType: 'direct',
            employeeId: id,
            sender: 'employee',
            content: replyText,
            metadata: { callId: callResult.call.id },
          })
          .returning();

        res.json({
          userMessage: userMsg,
          replyMessage: botMsg,
          agentCall: callResult.call,
          audio: callResult.audio,
        });
        return;
      }

      // Retrieve recent chat history + isolated & shared memories
      const [history, semanticMems] = await Promise.all([
        db
          .select()
          .from(messages)
          .where(eq(messages.employeeId, id))
          .orderBy(desc(messages.createdAt))
          .limit(10),
        searchSemanticMemories(content, id, 4),
      ]);

      const historyText = history
        .reverse()
        .map((m) => `${m.sender === 'manager' ? 'المدير' : emp.nameAr}: ${m.content}`)
        .join('\n');
      const memText = semanticMems.map((m) => `- ${m.content}`).join('\n');

      const keys = await getProviderKeys();
      const configuredEngine = (emp.engine as EngineProvider) || 'gemini';
      const hasExternalKey =
        configuredEngine === 'gemini' ||
        (configuredEngine === 'nvidia' && Boolean(keys.nvidia)) ||
        (configuredEngine === 'groq' && Boolean(keys.groq)) ||
        (configuredEngine === 'openrouter' && Boolean(keys.openrouter));

      const effectiveEngine: EngineProvider = hasExternalKey ? configuredEngine : 'gemini';
      const effectiveModel = hasExternalKey ? emp.modelName : 'gemini-4-hydrogen';

      const inference = await runEmployeeInference({
        engine: effectiveEngine,
        modelName: effectiveModel,
        systemInstruction: `${emp.personalityPrompt}
أجب على المدير بشكل طبيعي وعملي ومباشر باللهجة المصرية.
${memText ? `\nسياق من الذاكرة المستمرة:\n${memText}` : ''}`,
        prompt: `سجل المحادثة الأخيرة:\n${historyText}\n\nرسالة المدير الآن: ${content}`,
        useGoogleSearch: effectiveEngine === 'gemini' && /ابحث|بحث|أخبار|جوجل|معلومات/.test(content),
        providerKeys: keys,
      });

      const finalReplyText =
        !hasExternalKey
          ? `${inference.text}\n\n_(ملاحظة: تم الرد عبر Google Gemini مؤقتاً لأن مفتاح ${configuredEngine.toUpperCase()} غير مضبوط في الإعدادات)_`
          : inference.text;

      const [replyMsg] = await db
        .insert(messages)
        .values({
          channelType: 'direct',
          employeeId: id,
          sender: 'employee',
          content: finalReplyText,
          metadata: {
            providerUsed: inference.providerUsed,
            modelUsed: inference.modelUsed,
            sources: inference.sources,
          },
        })
        .returning();

      if (content.length > 25) {
        void addMemory(
          'employee',
          id,
          'conversation',
          `محادثة مع المدير حول: ${content.slice(0, 120)} -> الرد: ${inference.text.slice(0, 150)}`,
          3,
        );
      }

      let audio: { audioBase64: string; mimeType: string } | null = null;
      if (withAudio && inference.text) {
        try {
          audio = await synthesizeSpeech(inference.text, emp.voiceName);
        } catch {
          // Optional TTS
        }
      }

      res.json({ userMessage: userMsg, replyMessage: replyMsg, audio });
    } catch (error) {
      console.error('Chat error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر إرسال الرسالة.',
      });
    }
  });

  // Turn-based Voice Call Endpoint (works seamlessly with mic audio or typed fallback)
  app.post('/api/calls/voice-turn', requireAuth, async (req: AuthRequest, res) => {
    try {
      const employeeId = Number(req.body?.employeeId);
      const audioBase64 = req.body?.audioBase64 as string | undefined;
      const mimeType = (req.body?.mimeType as string) || 'audio/webm';
      const textOverride = req.body?.text as string | undefined;

      const [emp] = await db.select().from(employees).where(eq(employees.id, employeeId));
      if (!emp || emp.isTerminated) {
        res.status(400).json({ error: 'الموظف غير متاح للمكالمة.' });
        return;
      }

      let userText = textOverride?.trim() || '';
      if (!userText && audioBase64) {
        userText = await transcribeAudio(audioBase64, mimeType);
      }
      if (!userText) {
        res.status(400).json({ error: 'لم يتم التقاط صوت واضح.' });
        return;
      }

      const keys = await getProviderKeys();
      const configuredEngine = (emp.engine as EngineProvider) || 'gemini';
      const hasExternalKey =
        configuredEngine === 'gemini' ||
        (configuredEngine === 'nvidia' && Boolean(keys.nvidia)) ||
        (configuredEngine === 'groq' && Boolean(keys.groq)) ||
        (configuredEngine === 'openrouter' && Boolean(keys.openrouter));

      const effectiveEngine: EngineProvider = hasExternalKey ? configuredEngine : 'gemini';
      const effectiveModel = hasExternalKey ? emp.modelName : 'gemini-3.5-flash-lite';

      const inference = await runEmployeeInference({
        engine: effectiveEngine,
        modelName: effectiveModel,
        systemInstruction: `${emp.personalityPrompt}\nأنت في مكالمة صوتية مباشرة مع ياسر المدير. رد بإيجاز ووضوح ودفء باللهجة المصرية.`,
        prompt: userText,
        providerKeys: keys,
      });

      let tts: { audioBase64: string; mimeType: string } | null = null;
      try {
        tts = await synthesizeSpeech(inference.text, emp.voiceName);
      } catch (ttsErr) {
        console.warn('Voice turn TTS skipped:', ttsErr instanceof Error ? ttsErr.message : ttsErr);
      }

      await db.insert(callLogs).values({
        callType: 'voice_direct',
        initiator: 'المدير',
        target: emp.nameAr,
        status: 'completed',
        transcript: [
          { speaker: 'المدير', text: userText, timestamp: new Date().toISOString() },
          { speaker: emp.nameAr, text: inference.text, timestamp: new Date().toISOString() },
        ],
        outcome: `مكالمة صوتية تفاعلية مع ${emp.nameAr}`,
        durationSec: 10,
      });

      res.json({
        userTranscript: userText,
        replyText: inference.text,
        audioBase64: tts?.audioBase64 || null,
        mimeType: tts?.mimeType || null,
        providerUsed: inference.providerUsed,
      });
    } catch (error) {
      console.error('Voice turn error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر معالجة الدور الصوتي.',
      });
    }
  });

  // Explicit Agent-to-Agent Call Endpoint
  app.post('/api/calls/agent-to-agent', requireAuth, async (req: AuthRequest, res) => {
    try {
      const initiatorSlug = String(req.body?.initiatorSlug || 'salma');
      const targetSlug = String(req.body?.targetSlug || 'mohamed');
      const purpose = String(req.body?.purpose || 'تنسيق عمل عاجل');
      const moveTargetToManagerOffice = Boolean(req.body?.moveTargetToManagerOffice);
      const result = await executeAgentToAgentCall({
        initiatorSlug,
        targetSlug,
        purpose,
        moveTargetToManagerOffice,
        generateAudio: true,
      });
      res.json(result);
    } catch (error) {
      console.error('Agent call error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'فشل الاتصال الداخلي.',
      });
    }
  });

  // Internal Group Meeting inside CalSync
  app.post('/api/meetings/internal', requireAuth, async (req: AuthRequest, res) => {
    try {
      const topic = String(req.body?.topic || 'اجتماع تنسيقي للفريق').trim();
      const participantSlugs = (req.body?.participants as string[]) || [
        'salma',
        'mohamed',
        'laila',
        'omar',
      ];
      const all = await db.select().from(employees);
      const invited = all.filter(
        (e) =>
          !e.isTerminated &&
          e.attendanceStatus !== 'غائب' &&
          participantSlugs.includes(e.slug),
      );

      for (const emp of invited) {
        await moveEmployeeToZone(emp.id, 'meeting_room', 'في اجتماع');
      }

      const keys = await getProviderKeys();
      const responses: Array<{ employeeName: string; roleAr: string; text: string }> = [];

      for (const emp of invited) {
        try {
          const r = await runEmployeeInference({
            engine: (emp.engine as EngineProvider) || 'gemini',
            modelName: emp.modelName,
            systemInstruction: `${emp.personalityPrompt}\nأنت الآن في اجتماع جماعي داخل غرفة اجتماعات CalSync حول: ${topic}. قدم مداخلة عملية موجزة (2-3 جمل بالمصري) من زاوية تخصصك.`,
            prompt: `المدير بدأ اجتماعاً بعنوان: "${topic}". ما هي خطتك أو رأيك؟`,
            providerKeys: keys,
          });
          responses.push({
            employeeName: emp.nameAr,
            roleAr: emp.roleAr,
            text: r.text,
          });
        } catch {
          const fallback = await runEmployeeInference({
            engine: 'gemini',
            modelName: 'gemini-3.5-flash-lite',
            systemInstruction: emp.personalityPrompt,
            prompt: `مداخلة مختصرة في اجتماع عن: ${topic}`,
          });
          responses.push({
            employeeName: emp.nameAr,
            roleAr: emp.roleAr,
            text: fallback.text,
          });
        }
      }

      const summary = responses.map((r) => `• ${r.employeeName}: ${r.text}`).join('\n');
      const [meeting] = await db
        .insert(meetings)
        .values({
          title: topic,
          meetingType: 'internal',
          invitees: invited.map((e) => e.nameAr),
          summary,
          status: 'completed',
        })
        .returning();

      await addMemory('company', null, 'meeting', `محضر اجتماع "${topic}": ${summary.slice(0, 400)}`, 4);
      await logAudit('المدير', 'internal_meeting', 'meeting', meeting.id, { topic });

      // Return employees to desks after meeting
      setTimeout(async () => {
        for (const emp of invited) {
          const deskZone = `desk_${emp.slug}` as keyof typeof OFFICE_ZONES;
          if (OFFICE_ZONES[deskZone]) {
            await moveEmployeeToZone(emp.id, deskZone, 'متصل');
          }
        }
      }, 6000);

      res.json({ meeting, responses });
    } catch (error) {
      console.error('Internal meeting error:', error);
      res.status(500).json({ error: 'تعذر عقد الاجتماع الداخلي.' });
    }
  });

  // Real Google Meet Creation
  app.post('/api/meetings/google-meet', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({
          error: 'يرجى إعادة تسجيل الدخول بحساب Google لمنح صلاحية إنشاء Google Meet.',
        });
        return;
      }

      const title = String(req.body?.title || 'CalSync Executive Meeting').trim();
      const scheduledAt = req.body?.scheduledAt
        ? String(req.body.scheduledAt)
        : new Date().toISOString();
      const invitees = Array.isArray(req.body?.invitees)
        ? (req.body.invitees as string[])
        : [];

      const created = await workspace.createGoogleMeetSpace(
        req.workspaceToken,
        title,
        scheduledAt,
        invitees,
      );

      const [saved] = await db
        .insert(meetings)
        .values({
          title,
          meetingType: 'google_meet',
          meetUri: created.meetingUri,
          spaceName: created.spaceName,
          calendarEventId: created.calendarEventId ?? null,
          scheduledAt: new Date(scheduledAt),
          invitees,
          status: 'scheduled',
        })
        .returning();

      await logAudit('المدير', 'create_google_meet', 'meeting', saved.id, {
        meetUri: created.meetingUri,
      });

      res.json({ meeting: saved });
    } catch (error) {
      console.error('Google Meet create error:', error);
      res.status(500).json({
        error:
          error instanceof Error ? error.message : 'تعذر إنشاء اجتماع Google Meet.',
      });
    }
  });

  app.post('/api/meetings/:id/summary', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const [meeting] = await db.select().from(meetings).where(eq(meetings.id, id));
      if (!meeting) {
        res.status(404).json({ error: 'الاجتماع غير موجود.' });
        return;
      }

      let rawSource = meeting.summary || '';
      if (meeting.meetingType === 'google_meet' && meeting.spaceName && req.workspaceToken) {
        const rec = await workspace.fetchMeetConferenceRecords(
          req.workspaceToken,
          meeting.spaceName,
        );
        if (rec.transcriptText) {
          rawSource = rec.transcriptText;
        } else if (rec.records.length === 0) {
          res.status(400).json({
            error:
              'لا توجد تسجيلات أو نصوص متاحة بعد لهذا الاجتماع في Google Meet (يتطلب بدء الاجتماع وتفعيل النسخ النصي في حساب المضيف).',
          });
          return;
        }
      }

      if (!rawSource.trim()) {
        res.status(400).json({ error: 'لا يوجد نص متاح لاستخراج ملخص للاجتماع.' });
        return;
      }

      const summaryRes = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `لخص نص الاجتماع التالي إلى: 1) القرارات الرئيسية 2) المهام المطلوبة 3) الخطوات القادمة:\n\n${rawSource.slice(0, 8000)}`,
        store: false,
      });

      const finalSummary = summaryRes.output_text?.trim() || rawSource;
      const [updated] = await db
        .update(meetings)
        .set({ summary: finalSummary, status: 'completed' })
        .where(eq(meetings.id, id))
        .returning();

      res.json({ meeting: updated });
    } catch (error) {
      console.error('Meeting summary error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر استخراج ملخص الاجتماع.',
      });
    }
  });

  // Daily Tasks Board CRUD & Approval
  app.get('/api/tasks', requireAuth, async (_req, res) => {
    const list = await db.select().from(tasks).orderBy(desc(tasks.createdAt)).limit(60);
    res.json({ tasks: list });
  });

  app.post('/api/tasks', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (req.workspaceToken) setSessionWorkspaceToken(req.workspaceToken);
      const instruction = String(req.body?.instruction || '').trim();
      if (!instruction) {
        res.status(400).json({ error: 'يرجى كتابة تفاصيل المهمة.' });
        return;
      }
      const result = await createAndRouteDailyTask(instruction, req.body?.priority, {
        assignedEmployeeId: req.body?.assignedEmployeeId
          ? Number(req.body.assignedEmployeeId)
          : undefined,
        isRecurring: Boolean(req.body?.isRecurring),
        recurrenceIntervalMinutes: req.body?.recurrenceIntervalMinutes
          ? Number(req.body.recurrenceIntervalMinutes)
          : undefined,
      });
      res.json(result);
    } catch (error) {
      console.error('Create task error:', error);
      res.status(500).json({ error: 'تعذر إضافة المهمة.' });
    }
  });

  app.patch('/api/tasks/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const body = req.body as Record<string, unknown>;
      const patch: Partial<typeof tasks.$inferInsert> = { updatedAt: new Date() };

      if (typeof body['title'] === 'string') patch.title = body['title'];
      if (typeof body['description'] === 'string') patch.description = body['description'];
      if (typeof body['priority'] === 'string') patch.priority = body['priority'];
      if (typeof body['status'] === 'string') patch.status = body['status'];
      if (typeof body['assignedEmployeeId'] === 'number') {
        patch.assignedEmployeeId = body['assignedEmployeeId'];
      }
      if (typeof body['isRecurring'] === 'boolean') {
        patch.isRecurring = body['isRecurring'];
      }

      const [updated] = await db
        .update(tasks)
        .set(patch)
        .where(eq(tasks.id, id))
        .returning();

      if (updated?.status === 'new') {
        void executeTaskById(updated.id);
      }

      broadcastOfficeEvent('task:updated', updated);
      await logAudit('المدير', 'update_task', 'task', id, body);
      res.json({ task: updated });
    } catch (error) {
      console.error('Update task error:', error);
      res.status(500).json({ error: 'تعذر تحديث المهمة.' });
    }
  });

  app.post('/api/tasks/:id/approve', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const approved = Boolean(req.body?.approved);
      const [updated] = await db
        .update(tasks)
        .set({
          approvalStatus: approved ? 'approved' : 'rejected',
          status: approved ? 'new' : 'paused',
          updatedAt: new Date(),
        })
        .where(eq(tasks.id, id))
        .returning();

      await logAudit('المدير', approved ? 'approve_task' : 'reject_task', 'task', id);
      if (approved && updated) {
        void executeTaskById(updated.id);
      }
      broadcastOfficeEvent('task:updated', updated);
      res.json({ task: updated });
    } catch (error) {
      console.error('Approve task error:', error);
      res.status(500).json({ error: 'تعذر تحديث حالة الموافقة.' });
    }
  });

  app.get('/api/tasks/:id/steps', requireAuth, async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const steps = await db
      .select()
      .from(taskSteps)
      .where(eq(taskSteps.taskId, id))
      .orderBy(taskSteps.createdAt);
    res.json({ steps });
  });

  // Attendance & Leave Management
  app.post('/api/attendance/simulate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const mode = req.body?.mode as
        | 'morning_checkin'
        | 'virtual_absence_check'
        | 'end_of_day';
      await simulateVirtualShiftEvent(mode || 'morning_checkin');
      res.json({ ok: true });
    } catch (error) {
      console.error('Attendance simulate error:', error);
      res.status(500).json({ error: 'تعذر تحديث جدول الدوام الافتراضي.' });
    }
  });

  app.post('/api/employees/:id/leave-request', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const [emp] = await db.select().from(employees).where(eq(employees.id, id));
      if (!emp) {
        res.status(404).json({ error: 'الموظف غير موجود.' });
        return;
      }
      const [leave] = await db
        .insert(leaveRequests)
        .values({
          employeeId: id,
          leaveDate: String(req.body?.leaveDate || new Date(Date.now() + 86400000).toISOString().slice(0, 10)),
          reason: String(req.body?.reason || 'ظروف شخصية ليوم واحد'),
          status: 'pending',
        })
        .returning();

      await createNotification({
        employeeId: id,
        type: 'leave_request',
        title: `طلب إجازة من ${emp.nameAr}`,
        body: `${emp.nameAr}: ممكن أطلب إجازة بتاريخ ${leave.leaveDate}؟ السبب: ${leave.reason}`,
        actionRequired: true,
        relatedLeaveId: leave.id,
      });

      res.json({ leave });
    } catch (error) {
      console.error('Leave request error:', error);
      res.status(500).json({ error: 'تعذر إنشاء طلب الإجازة.' });
    }
  });

  app.post('/api/leaves/:id/review', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const approved = Boolean(req.body?.approved);
      const [leave] = await db
        .update(leaveRequests)
        .set({
          status: approved ? 'approved' : 'rejected',
          reviewedAt: new Date(),
        })
        .where(eq(leaveRequests.id, id))
        .returning();

      if (leave && approved) {
        await db
          .update(employees)
          .set({
            attendanceStatus: 'في إجازة',
            status: 'في إجازة',
            targetX: OFFICE_ZONES.outside.x,
            targetY: OFFICE_ZONES.outside.y,
            locationZone: 'outside',
          })
          .where(eq(employees.id, leave.employeeId));
        const [emp] = await db
          .select()
          .from(employees)
          .where(eq(employees.id, leave.employeeId));
        if (emp) broadcastOfficeEvent('employee:updated', emp);
      }

      await logAudit('المدير', approved ? 'approve_leave' : 'reject_leave', 'leave', id);
      res.json({ leave });
    } catch (error) {
      console.error('Review leave error:', error);
      res.status(500).json({ error: 'تعذر مراجعة طلب الإجازة.' });
    }
  });

  // Memories & Semantic Search (gemini-embedding-2)
  app.post('/api/memories/search', requireAuth, async (req: AuthRequest, res) => {
    try {
      const query = String(req.body?.query || '').trim();
      const employeeId = req.body?.employeeId ? Number(req.body.employeeId) : undefined;
      if (!query) {
        res.status(400).json({ error: 'يرجى إدخال نص البحث.' });
        return;
      }
      const results = await searchSemanticMemories(query, employeeId, 10);
      res.json({
        results: results.map(({ embedding: _emb, ...rest }) => rest),
      });
    } catch (error) {
      console.error('Memory search error:', error);
      res.status(500).json({ error: 'تعذر البحث الدلالي في الذاكرة.' });
    }
  });

  app.post('/api/memories', requireAuth, async (req: AuthRequest, res) => {
    try {
      const scope = req.body?.scope === 'employee' ? 'employee' : 'company';
      const employeeId =
        scope === 'employee' && req.body?.employeeId ? Number(req.body.employeeId) : null;
      const content = String(req.body?.content || '').trim();
      if (!content) {
        res.status(400).json({ error: 'المحتوى مطلوب.' });
        return;
      }
      const created = await addMemory(
        scope,
        employeeId,
        String(req.body?.category || 'instruction'),
        content,
        4,
      );
      const { embedding: _e, ...clean } = created;
      res.json({ memory: clean });
    } catch (error) {
      console.error('Create memory error:', error);
      res.status(500).json({ error: 'تعذر حفظ الذاكرة.' });
    }
  });

  // Google Workspace Routes
  app.get('/api/workspace/drive', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'تنتهي جلسة Google Drive، أعد تسجيل الدخول.' });
        return;
      }
      const q = String(req.query['q'] || '');
      const files = await workspace.listDriveFiles(req.workspaceToken, q, 24);
      res.json({ files });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر جلب ملفات Google Drive.',
      });
    }
  });

  app.post('/api/workspace/drive/folder', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Google Drive.' });
        return;
      }
      const folder = await workspace.createDriveFolder(
        req.workspaceToken,
        String(req.body?.name || 'CalSync Project'),
      );
      await logAudit('المدير', 'create_drive_folder', 'drive_folder', folder.id, {
        name: folder.name,
      });
      res.json({ folder });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر إنشاء المجلد.',
      });
    }
  });

  app.post('/api/workspace/docs', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Google Docs.' });
        return;
      }
      const doc = await workspace.createGoogleDoc(
        req.workspaceToken,
        String(req.body?.title || 'CalSync Document'),
        String(req.body?.content || ''),
      );
      await logAudit('المدير', 'create_google_doc', 'google_doc', doc.id, { title: doc.title });
      res.json({ doc });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر إنشاء مستند Google Docs.',
      });
    }
  });

  app.post('/api/workspace/sheets', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Google Sheets.' });
        return;
      }
      const sheet = await workspace.createGoogleSheet(
        req.workspaceToken,
        String(req.body?.title || 'CalSync Sheet'),
        Array.isArray(req.body?.rows) ? (req.body.rows as string[][]) : [['البند', 'الحالة']],
      );
      await logAudit('المدير', 'create_google_sheet', 'google_sheet', sheet.id, {
        title: sheet.title,
      });
      res.json({ sheet });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر إنشاء جدول Google Sheets.',
      });
    }
  });

  app.post('/api/workspace/slides', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Google Slides.' });
        return;
      }
      const slidesData = Array.isArray(req.body?.slides)
        ? (req.body.slides as Array<{ heading: string; bullets: string[] }>)
        : [{ heading: 'ملخص المشروع', bullets: ['تم الإنشاء عبر CalSync'] }];
      const pres = await workspace.createGoogleSlides(
        req.workspaceToken,
        String(req.body?.title || 'CalSync Presentation'),
        slidesData,
      );
      await logAudit('المدير', 'create_google_slides', 'google_slides', pres.id, {
        title: pres.title,
      });
      res.json({ presentation: pres });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر إنشاء عرض Google Slides.',
      });
    }
  });

  app.post('/api/workspace/analyze-file', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Google Drive.' });
        return;
      }
      const fileId = String(req.body?.fileId || '');
      const mimeType = req.body?.mimeType ? String(req.body.mimeType) : undefined;
      const file = await workspace.readDriveFileContent(req.workspaceToken, fileId, mimeType);

      const analysis = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input:
          file.mimeType === 'application/pdf'
            ? [
                {
                  type: 'document',
                  data: file.content,
                  mime_type: 'application/pdf',
                },
                {
                  type: 'text',
                  text: `حلل ملف PDF التالي ("${file.name}") وقدم ملخصاً تنفيذياً وأهم النقاط والتوصيات باللغة العربية.`,
                },
              ]
            : `حلل المستند التالي ("${file.name}") وقدم ملخصاً تنفيذياً وأهم النقاط باللغة العربية:\n\n${file.content.slice(0, 10000)}`,
        store: false,
      });

      res.json({
        fileName: file.name,
        analysis: analysis.output_text?.trim() || '',
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر تحليل الملف.',
      });
    }
  });

  app.get('/api/workspace/calendar', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Google Calendar.' });
        return;
      }
      const events = await workspace.listCalendarEvents(req.workspaceToken);
      res.json({ events });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر قراءة Google Calendar.',
      });
    }
  });

  app.get('/api/workspace/gmail', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Gmail.' });
        return;
      }
      const messagesList = await workspace.listGmailMessages(req.workspaceToken, 8);
      res.json({ messages: messagesList });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر قراءة رسائل Gmail.',
      });
    }
  });

  app.post('/api/workspace/gmail/draft', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Gmail.' });
        return;
      }
      const draft = await workspace.createGmailDraft(
        req.workspaceToken,
        String(req.body?.to || ''),
        String(req.body?.subject || ''),
        String(req.body?.body || ''),
      );
      await logAudit('المدير', 'create_gmail_draft', 'gmail_draft', draft.id || null);
      res.json({ draft });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر إنشاء مسودة البريد.',
      });
    }
  });

  app.post('/api/workspace/gmail/send', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Gmail.' });
        return;
      }
      if (!req.body?.confirmedByManager) {
        res.status(400).json({ error: 'مطلوب تأكيد صريح من المدير قبل إرسال أي بريد خارجي.' });
        return;
      }
      const sent = await workspace.sendGmailMessage(
        req.workspaceToken,
        String(req.body?.to || ''),
        String(req.body?.subject || ''),
        String(req.body?.body || ''),
      );
      await logAudit('المدير', 'send_gmail', 'gmail_message', sent.id || null, {
        to: req.body?.to,
        subject: req.body?.subject,
      });
      res.json({ sent });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر إرسال البريد.',
      });
    }
  });

  app.get('/api/workspace/tasks', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Google Tasks.' });
        return;
      }
      const items = await workspace.listGoogleTasks(req.workspaceToken);
      res.json({ tasks: items });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر جلب Google Tasks.',
      });
    }
  });

  app.post('/api/workspace/tasks', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Google Tasks.' });
        return;
      }
      const created = await workspace.createGoogleTask(
        req.workspaceToken,
        String(req.body?.title || ''),
        String(req.body?.notes || ''),
      );
      res.json({ task: created });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر إنشاء Google Task.',
      });
    }
  });

  app.get('/api/workspace/contacts', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(401).json({ error: 'يلزم تصريح Contacts.' });
        return;
      }
      const contacts = await workspace.listGoogleContacts(req.workspaceToken);
      res.json({ contacts });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر جلب جهات الاتصال.',
      });
    }
  });

  // Notifications & Settings
  app.post('/api/notifications/read-all', requireAuth, async (_req, res) => {
    await db.update(notifications).set({ isRead: true });
    res.json({ ok: true });
  });

  app.patch('/api/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { key, value } = req.body as {
        key: string;
        value: Record<string, unknown>;
      };
      if (!key || !value) {
        res.status(400).json({ error: 'مفتاح الإعداد وقيمته مطلوبان.' });
        return;
      }

      if (key === 'provider_keys') {
        const [existing] = await db
          .select()
          .from(companySettings)
          .where(eq(companySettings.key, 'provider_keys'));
        const prev = (existing?.value ?? {}) as Record<string, string>;
        const merged = {
          nvidia: typeof value['nvidia'] === 'string' && value['nvidia'].trim() ? value['nvidia'].trim() : prev.nvidia || '',
          groq: typeof value['groq'] === 'string' && value['groq'].trim() ? value['groq'].trim() : prev.groq || '',
          openrouter: typeof value['openrouter'] === 'string' && value['openrouter'].trim() ? value['openrouter'].trim() : prev.openrouter || '',
        };
        await db
          .insert(companySettings)
          .values({ key: 'provider_keys', value: merged, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: companySettings.key,
            set: { value: merged, updatedAt: new Date() },
          });
        await logAudit('المدير', 'update_provider_keys', 'settings', 'provider_keys');
        res.json({
          ok: true,
          provider_keys_status: {
            nvidia: Boolean(merged.nvidia || process.env['NVIDIA_API_KEY']),
            groq: Boolean(merged.groq || process.env['GROQ_API_KEY']),
            openrouter: Boolean(merged.openrouter || process.env['OPENROUTER_API_KEY']),
            gemini: Boolean(process.env['GEMINI_API_KEY']),
          },
        });
        return;
      }

      await db
        .insert(companySettings)
        .values({ key, value, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: companySettings.key,
          set: { value, updatedAt: new Date() },
        });
      await logAudit('المدير', 'update_setting', 'settings', key);
      res.json({ ok: true });
    } catch (error) {
      console.error('Update settings error:', error);
      res.status(500).json({ error: 'تعذر حفظ الإعدادات.' });
    }
  });

  // Test Workspace OAuth connection cleanly
  app.post('/api/workspace/test', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.workspaceToken) {
        res.status(400).json({
          connected: false,
          error: 'لا توجد جلسة Google Workspace نشطة. اضغط "ربط حساب Google Workspace" أولاً.',
        });
        return;
      }
      setSessionWorkspaceToken(req.workspaceToken);
      const files = await workspace.listDriveFiles(req.workspaceToken, '', 5);
      res.json({
        connected: true,
        filesCount: files.length,
        message: `تم التحقق بنجاح! حساب Google Workspace متصل (تمت قراءة ${files.length} ملف من Drive).`,
      });
    } catch (error) {
      res.status(400).json({
        connected: false,
        error: error instanceof Error ? error.message : 'تعذر الاتصال بخدمات Google Workspace.',
      });
    }
  });

  // Admin Panel Overview & CalSync Website API Key Management
  app.get('/api/admin/overview', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const [keyRow] = await db
        .select()
        .from(companySettings)
        .where(eq(companySettings.key, 'site_api_key'));
      const [empList, taskList, recentAudit] = await Promise.all([
        db.select().from(employees),
        db.select().from(tasks).orderBy(desc(tasks.createdAt)).limit(40),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(15),
      ]);
      const siteKeyMeta = (keyRow?.value ?? null) as {
        hash?: string;
        preview?: string;
        createdAt?: string;
        lastUsedAt?: string | null;
      } | null;

      res.json({
        siteApiKey: siteKeyMeta?.hash
          ? {
              hasKey: true,
              preview: siteKeyMeta.preview || 'cs_live_••••',
              createdAt: siteKeyMeta.createdAt || null,
              lastUsedAt: siteKeyMeta.lastUsedAt || null,
            }
          : { hasKey: false, preview: null, createdAt: null, lastUsedAt: null },
        stats: {
          activeEmployees: empList.filter((e) => !e.isTerminated).length,
          completedTasks: taskList.filter((t) => t.status === 'completed').length,
          pendingTasks: taskList.filter((t) => t.status === 'new' || t.status === 'in_progress').length,
          failedTasks: taskList.filter((t) => t.status === 'failed').length,
        },
        recentAudit,
      });
    } catch (error) {
      console.error('Admin overview error:', error);
      res.status(500).json({ error: 'تعذر تحميل بيانات لوحة الأدمن.' });
    }
  });

  app.post('/api/admin/api-key', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const rawKey = `cs_live_${crypto.randomBytes(24).toString('hex')}`;
      const hash = crypto.createHash('sha256').update(rawKey).digest('hex');
      const preview = `${rawKey.slice(0, 12)}...${rawKey.slice(-4)}`;
      const createdAt = new Date().toISOString();

      await db
        .insert(companySettings)
        .values({
          key: 'site_api_key',
          value: { hash, preview, createdAt, lastUsedAt: null },
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: companySettings.key,
          set: {
            value: { hash, preview, createdAt, lastUsedAt: null },
            updatedAt: new Date(),
          },
        });

      await logAudit('المدير', 'generate_site_api_key', 'settings', 'site_api_key', { preview });
      res.json({ apiKey: rawKey, preview, createdAt });
    } catch (error) {
      console.error('Generate site API key error:', error);
      res.status(500).json({ error: 'تعذر إنشاء مفتاح API الخاص بالموقع.' });
    }
  });

  app.delete('/api/admin/api-key', requireAuth, async (_req: AuthRequest, res) => {
    try {
      await db.delete(companySettings).where(eq(companySettings.key, 'site_api_key'));
      await logAudit('المدير', 'revoke_site_api_key', 'settings', 'site_api_key');
      res.json({ ok: true });
    } catch (error) {
      console.error('Revoke site API key error:', error);
      res.status(500).json({ error: 'تعذر إلغاء مفتاح API.' });
    }
  });

  app.post('/api/admin/switch-all-gemini', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const all = await db.select().from(employees);
      for (const emp of all) {
        await db
          .update(employees)
          .set({ engine: 'gemini', modelName: 'gemini-4-hydrogen', updatedAt: new Date() })
          .where(eq(employees.id, emp.id));
      }
      const updated = await db.select().from(employees);
      broadcastOfficeEvent('employees:bulk_updated', updated);
      await logAudit('المدير', 'switch_all_employees_gemini', 'employee', 'all');
      res.json({ ok: true, employees: updated });
    } catch (error) {
      console.error('Switch all gemini error:', error);
      res.status(500).json({ error: 'تعذر تحويل الموظفين إلى Gemini.' });
    }
  });

  app.post('/api/admin/retry-failed-tasks', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const failed = await db.select().from(tasks).where(eq(tasks.status, 'failed'));
      for (const t of failed) {
        await db
          .update(tasks)
          .set({ status: 'new', updatedAt: new Date() })
          .where(eq(tasks.id, t.id));
        void executeTaskById(t.id);
      }
      res.json({ ok: true, count: failed.length });
    } catch (error) {
      console.error('Retry failed tasks error:', error);
      res.status(500).json({ error: 'تعذر إعادة تشغيل المهام.' });
    }
  });

  // External Website API v1 authenticated with Admin-generated CalSync API Key (X-CallSync-Key or Bearer)
  const requireSiteApiKey = async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    const headerKey =
      (req.headers['x-callsync-key'] as string | undefined) ||
      (req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : undefined);
    if (!headerKey || !headerKey.startsWith('cs_live_')) {
      res.status(401).json({ error: 'Missing or invalid CalSync API key.' });
      return;
    }
    const [row] = await db
      .select()
      .from(companySettings)
      .where(eq(companySettings.key, 'site_api_key'));
    const meta = (row?.value ?? null) as { hash?: string; preview?: string; createdAt?: string } | null;
    if (!meta?.hash) {
      res.status(401).json({ error: 'No active CalSync API key is configured.' });
      return;
    }
    const candidateHash = crypto.createHash('sha256').update(headerKey).digest('hex');
    const a = Buffer.from(candidateHash, 'hex');
    const b = Buffer.from(meta.hash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(403).json({ error: 'Invalid CalSync API key.' });
      return;
    }
    await db
      .update(companySettings)
      .set({
        value: { ...meta, lastUsedAt: new Date().toISOString() },
        updatedAt: new Date(),
      })
      .where(eq(companySettings.key, 'site_api_key'));
    next();
  };

  app.get('/api/v1/status', requireSiteApiKey, async (_req, res) => {
    const [empList, taskList] = await Promise.all([
      db.select().from(employees),
      db.select().from(tasks).orderBy(desc(tasks.createdAt)).limit(20),
    ]);
    res.json({
      company: 'CalSync',
      employees: empList.map((e) => ({
        slug: e.slug,
        name: e.nameAr,
        role: e.roleAr,
        status: e.status,
        attendanceStatus: e.attendanceStatus,
        engine: e.engine,
      })),
      recentTasks: taskList.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
      })),
    });
  });

  app.post('/api/v1/commands', requireSiteApiKey, async (req, res) => {
    const command = String(req.body?.command || '').trim();
    if (!command) {
      res.status(400).json({ error: 'command is required.' });
      return;
    }
    const result = await processNaturalCommand(command);
    res.json(result);
  });

  const server = http.createServer(app);
  attachWebSockets(server);

  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CalSync server listening on http://0.0.0.0:${PORT}`);
    // Boot autonomous workers & ensure initial company state
    void ensureCompanySeeded()
      .then(() => startBackgroundEngine())
      .catch((err) => console.error('Background engine startup failed:', err));
  });
}

startServer().catch((err) => {
  console.error('Fatal server error:', err);
  process.exit(1);
});
