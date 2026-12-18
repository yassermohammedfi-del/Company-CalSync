import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  attendanceLogs,
  auditLogs,
  callLogs,
  companySettings,
  employees,
  leaveRequests,
  memories,
  messages,
  notifications,
  tasks,
  taskSteps,
} from '../db/schema.ts';
import {
  cosineSimilarity,
  embedText,
  runEmployeeInference,
  runFastClassifier,
  synthesizeDialogue,
  type EngineProvider,
  type ProviderKeys,
} from './ai-clients.ts';
import { broadcastOfficeEvent } from './realtime.ts';
import { ensureCompanySeeded, OFFICE_ZONES } from './seed.ts';
import * as workspace from './workspace.ts';

const activeTaskLocks = new Set<number>();
let workerInterval: NodeJS.Timeout | null = null;
let schedulerInterval: NodeJS.Timeout | null = null;
let movementInterval: NodeJS.Timeout | null = null;
let lastSocialTickAt = 0;

// In-memory latest Workspace token only for active authenticated manager session (optional for autonomous background Docs/Drive saving when manager is connected)
let sessionWorkspaceToken: string | null = null;

export function setSessionWorkspaceToken(token: string | null) {
  if (token) {
    sessionWorkspaceToken = token;
  }
}

export function getSessionWorkspaceToken(): string | null {
  return sessionWorkspaceToken;
}

export async function getProviderKeys(): Promise<ProviderKeys> {
  const [row] = await db
    .select()
    .from(companySettings)
    .where(eq(companySettings.key, 'provider_keys'));
  const val = (row?.value ?? {}) as Record<string, string>;
  return {
    nvidia: val.nvidia || process.env['NVIDIA_API_KEY'] || '',
    groq: val.groq || process.env['GROQ_API_KEY'] || '',
    openrouter: val.openrouter || process.env['OPENROUTER_API_KEY'] || '',
  };
}

export async function logAudit(
  actor: string,
  action: string,
  targetType: string,
  targetId: string | number | null,
  details: Record<string, unknown> = {},
  status = 'success',
) {
  await db.insert(auditLogs).values({
    actor,
    action,
    targetType,
    targetId: targetId ? String(targetId) : null,
    details,
    status,
  });
}

export async function addMemory(
  scope: 'employee' | 'company',
  employeeId: number | null,
  category: string,
  content: string,
  importance = 3,
) {
  const embedding = await embedText(content);
  const [created] = await db
    .insert(memories)
    .values({
      scope,
      employeeId,
      category,
      content,
      embedding,
      importance,
    })
    .returning();
  return created;
}

export async function searchSemanticMemories(
  query: string,
  employeeId?: number | null,
  limit = 6,
) {
  const queryVec = await embedText(query);
  const allRows = await db
    .select()
    .from(memories)
    .orderBy(desc(memories.createdAt))
    .limit(80);

  const filtered = allRows.filter((m) => {
    if (m.scope === 'company') return true;
    if (employeeId && m.employeeId === employeeId) return true;
    return !employeeId;
  });

  if (!queryVec) {
    return filtered.slice(0, limit).map((m) => ({ ...m, score: 0.5 }));
  }

  return filtered
    .map((m) => ({
      ...m,
      score: Array.isArray(m.embedding) ? cosineSimilarity(queryVec, m.embedding) : 0.1,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export async function moveEmployeeToZone(
  employeeId: number,
  zone: keyof typeof OFFICE_ZONES,
  newStatus?: string,
) {
  const coords = OFFICE_ZONES[zone];
  const updateData: Partial<typeof employees.$inferInsert> = {
    targetX: coords.x,
    targetY: coords.y,
    locationZone: zone,
    updatedAt: new Date(),
  };
  if (newStatus) updateData.status = newStatus;

  const [updated] = await db
    .update(employees)
    .set(updateData)
    .where(eq(employees.id, employeeId))
    .returning();

  if (updated) {
    broadcastOfficeEvent('employee:updated', updated);
  }
  return updated;
}

export async function createNotification(params: {
  employeeId?: number | null;
  type: string;
  title: string;
  body: string;
  actionRequired?: boolean;
  relatedTaskId?: number;
  relatedLeaveId?: number;
}) {
  const [notifSetting] = await db
    .select()
    .from(companySettings)
    .where(eq(companySettings.key, 'notifications'));
  const cfg = (notifSetting?.value ?? {}) as { quietMode?: boolean };
  if (cfg.quietMode && !params.actionRequired) {
    return null;
  }

  const [created] = await db
    .insert(notifications)
    .values({
      employeeId: params.employeeId ?? null,
      type: params.type,
      title: params.title,
      body: params.body,
      actionRequired: Boolean(params.actionRequired),
      relatedTaskId: params.relatedTaskId,
      relatedLeaveId: params.relatedLeaveId,
    })
    .returning();

  broadcastOfficeEvent('notification:created', created);
  return created;
}

export async function executeAgentToAgentCall(params: {
  initiatorSlug: string;
  targetSlug: string;
  purpose: string;
  moveTargetToManagerOffice?: boolean;
  generateAudio?: boolean;
}) {
  const [initiator] = await db
    .select()
    .from(employees)
    .where(eq(employees.slug, params.initiatorSlug));
  const [target] = await db
    .select()
    .from(employees)
    .where(eq(employees.slug, params.targetSlug));

  if (!initiator || !target) {
    throw new Error('أحد الموظفين غير موجود لإجراء الاتصال الداخلي.');
  }
  if (initiator.isTerminated || target.isTerminated) {
    throw new Error('لا يمكن إجراء اتصال داخلي مع موظف مفصول.');
  }

  const keys = await getProviderKeys();

  await db
    .update(employees)
    .set({ status: 'في مكالمة', updatedAt: new Date() })
    .where(inArray(employees.id, [initiator.id, target.id]));
  broadcastOfficeEvent('employee:updated', { id: initiator.id, status: 'في مكالمة' });
  broadcastOfficeEvent('employee:updated', { id: target.id, status: 'في مكالمة' });

  // Turn 1 & Turn 2: Fast concise dialogue with automatic Gemini backup if external key isn't set
  const inferFastLine = async (
    emp: typeof initiator,
    systemPrompt: string,
    userPrompt: string,
    fallbackLine: string,
  ): Promise<string> => {
    const engine = (emp.engine as EngineProvider) || 'gemini';
    const hasExternalKey =
      engine === 'gemini' ||
      (engine === 'nvidia' && Boolean(keys.nvidia)) ||
      (engine === 'groq' && Boolean(keys.groq)) ||
      (engine === 'openrouter' && Boolean(keys.openrouter));

    try {
      const r = await runEmployeeInference({
        engine: hasExternalKey ? engine : 'gemini',
        modelName: hasExternalKey ? emp.modelName : 'gemini-3.5-flash-lite',
        systemInstruction: systemPrompt,
        prompt: userPrompt,
        providerKeys: keys,
      });
      return r.text || fallbackLine;
    } catch {
      return fallbackLine;
    }
  };

  const line1 = await inferFastLine(
    initiator,
    `${initiator.personalityPrompt}\nاكتب جملة واحدة أو جملتين بالمصري الطبيعي جداً لزميلك ${target.nameAr} في مكالمة داخلية.`,
    `اتصل بـ ${target.nameAr} وبلّغه طلب المدير: ${params.purpose}`,
    `أهلاً يا ${target.nameAr}، المدير ياسر طالب: ${params.purpose}. ممكن تنفذ ده وتأكد عليا؟`,
  );

  const line2 = await inferFastLine(
    target,
    `${target.personalityPrompt}\nرد بإيجاز وطبيعية بالمصري (جملة أو جملتين) على ${initiator.nameAr}.`,
    `${initiator.nameAr} بتقولك: "${line1}". رد عليها.`,
    `حاضر يا ${initiator.nameAr}، تمام فهمت الطلب وجاري التحرك والتنفيذ فوراً.`,
  );

  const line3 = `تمام يا ${target.nameAr}، شكراً ليك. هبلغ المدير إنك بدأت التنفيذ.`;

  const transcript = [
    { speaker: initiator.nameAr, text: line1, timestamp: new Date().toISOString() },
    { speaker: target.nameAr, text: line2, timestamp: new Date().toISOString() },
    { speaker: initiator.nameAr, text: line3, timestamp: new Date().toISOString() },
  ];

  const [savedCall] = await db
    .insert(callLogs)
    .values({
      callType: 'agent_to_agent',
      initiator: initiator.nameAr,
      target: target.nameAr,
      status: 'completed',
      transcript,
      outcome: params.moveTargetToManagerOffice
        ? `${target.nameAr} تلقى الطلب ويتجه الآن إلى المكتب`
        : `تم التنسيق بين ${initiator.nameAr} و${target.nameAr}`,
      durationSec: 18,
    })
    .returning();

  // Restore initiator and move target immediately
  await db
    .update(employees)
    .set({ status: 'متصل', updatedAt: new Date() })
    .where(eq(employees.id, initiator.id));
  broadcastOfficeEvent('employee:updated', { id: initiator.id, status: 'متصل' });

  if (params.moveTargetToManagerOffice) {
    if (target.attendanceStatus === 'غائب' || target.attendanceStatus === 'خارج الشركة') {
      await db
        .update(employees)
        .set({ attendanceStatus: 'حاضر', updatedAt: new Date() })
        .where(eq(employees.id, target.id));
    }
    await moveEmployeeToZone(target.id, 'manager_office', 'يتجه إلى المكتب');
    await createNotification({
      employeeId: target.id,
      type: 'call_outcome',
      title: `تحديث حضور ${target.nameAr}`,
      body: `${initiator.nameAr} اتصلت بـ ${target.nameAr}، وهو الآن في طريقه إلى المكتب.`,
    });
  } else {
    await db
      .update(employees)
      .set({ status: 'متصل', updatedAt: new Date() })
      .where(eq(employees.id, target.id));
    broadcastOfficeEvent('employee:updated', { id: target.id, status: 'متصل' });
  }

  let audio: { audioBase64: string; mimeType: string } | null = null;
  if (params.generateAudio) {
    try {
      audio = await Promise.race([
        synthesizeDialogue([
          { speaker: initiator.nameAr, voice: initiator.voiceName, text: line1 },
          { speaker: target.nameAr, voice: target.voiceName, text: line2 },
        ]),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
      ]);
    } catch (e) {
      console.warn('TTS synthesis for agent call skipped:', e);
    }
  }

  await logAudit(initiator.nameAr, 'agent_to_agent_call', 'call_log', savedCall.id, {
    target: target.nameAr,
    purpose: params.purpose,
  });
  broadcastOfficeEvent('call:logged', savedCall);

  return { call: savedCall, audio };
}

function quickDetectCommand(commandText: string): {
  intent:
    | 'end_shift_all'
    | 'summon_employee'
    | 'agent_call'
    | 'create_task'
    | 'start_meeting'
    | 'general_instruction';
  targetSlug?: string;
  callerSlug?: string;
  summary: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
} | null {
  const txt = commandText.trim();
  const findMentionedSlugs = () => {
    const slugs: string[] = [];
    if (/سلمى|salma/i.test(txt)) slugs.push('salma');
    if (/محمد|mohamed/i.test(txt)) slugs.push('mohamed');
    if (/ليلى|laila/i.test(txt)) slugs.push('laila');
    if (/عمر|omar/i.test(txt)) slugs.push('omar');
    return slugs;
  };

  if (/انتهى الدوام|اطلعوا من الشركة|انصراف|خلصنا شغل/.test(txt)) {
    return { intent: 'end_shift_all', summary: txt, priority: 'high' };
  }

  const mentioned = findMentionedSlugs();
  if (/اتصل|اتصلي|كلم|كلمي/.test(txt) && mentioned.length >= 2) {
    return {
      intent: 'agent_call',
      callerSlug: mentioned[0],
      targetSlug: mentioned[1],
      summary: txt,
      priority: 'high',
    };
  }
  if (/اتصل|اتصلي|كلم|كلمي/.test(txt) && mentioned.length === 1 && mentioned[0] !== 'salma') {
    return {
      intent: 'agent_call',
      callerSlug: 'salma',
      targetSlug: mentioned[0],
      summary: txt,
      priority: 'high',
    };
  }
  if (/تعال|تعالى|احضر|روح مكتب|تعا المكتب|ييجي المكتب/.test(txt) && mentioned.length >= 1) {
    return {
      intent: 'summon_employee',
      targetSlug: mentioned[mentioned.length - 1],
      summary: txt,
      priority: 'high',
    };
  }
  if (/اجتماع|نجتمع|اعقد اجتماع|ابدأ اجتماع/.test(txt)) {
    return { intent: 'start_meeting', summary: txt, priority: 'high' };
  }
  if (mentioned.length === 1) {
    return {
      intent: 'create_task',
      targetSlug: mentioned[0],
      summary: txt,
      priority: /عاجل|فوراً|بسرعة|حالاً/.test(txt) ? 'urgent' : 'medium',
    };
  }
  return null;
}

export async function processNaturalCommand(
  commandText: string,
  workspaceToken?: string,
) {
  if (workspaceToken) {
    setSessionWorkspaceToken(workspaceToken);
  }
  const allEmployees = await db.select().from(employees);

  let parsed = quickDetectCommand(commandText);
  if (!parsed) {
    try {
      parsed = await runFastClassifier<{
        intent:
          | 'end_shift_all'
          | 'summon_employee'
          | 'agent_call'
          | 'create_task'
          | 'start_meeting'
          | 'general_instruction';
        targetSlug?: string;
        callerSlug?: string;
        summary: string;
        needsSearch?: boolean;
        needsDocOrSlides?: 'doc' | 'slides' | 'sheet' | 'none';
        priority?: 'low' | 'medium' | 'high' | 'urgent';
      }>(
        `أنت موجه الأوامر التنفيذي لشركة CalSync. حلل أمر المدير وحدد النية بدقة:
- end_shift_all: إذا أمر المدير الجميع بانتهاء الدوام والخروج من الشركة.
- summon_employee: إذا طلب من موظف محدد الحضور أو المجيء للمكتب.
- agent_call: إذا طلب من موظف الاتصال بموظف آخر.
- start_meeting: إذا طلب عقد اجتماع جماعي فوري للفريق.
- create_task: إذا طلب تنفيذ عمل أو بحث أو تقرير أو برمجة أو عرض تقديمي.
الموظفون: salma (سلمى), mohamed (محمد), laila (ليلى), omar (عمر).`,
        commandText,
        {
          type: 'object',
          properties: {
            intent: {
              type: 'string',
              enum: [
                'end_shift_all',
                'summon_employee',
                'agent_call',
                'create_task',
                'start_meeting',
                'general_instruction',
              ],
            },
            targetSlug: { type: 'string' },
            callerSlug: { type: 'string' },
            summary: { type: 'string' },
            needsSearch: { type: 'boolean' },
            needsDocOrSlides: { type: 'string', enum: ['doc', 'slides', 'sheet', 'none'] },
            priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
          },
          required: ['intent', 'summary'],
        },
      );
    } catch {
      parsed = { intent: 'create_task', summary: commandText, priority: 'medium' };
    }
  }

  await logAudit('المدير', 'natural_command', 'command', null, {
    commandText,
    parsed,
  });

  if (parsed.intent === 'end_shift_all') {
    const todayStr = new Date().toISOString().slice(0, 10);
    for (const emp of allEmployees) {
      if (emp.isTerminated) continue;
      // Safely pause any running tasks
      await db
        .update(tasks)
        .set({ status: 'paused', updatedAt: new Date() })
        .where(and(eq(tasks.assignedEmployeeId, emp.id), eq(tasks.status, 'in_progress')));

      await db
        .update(employees)
        .set({
          attendanceStatus: 'خارج الشركة',
          status: 'خارج الشركة',
          targetX: OFFICE_ZONES.outside.x,
          targetY: OFFICE_ZONES.outside.y,
          locationZone: 'outside',
          updatedAt: new Date(),
        })
        .where(eq(employees.id, emp.id));

      await db.insert(attendanceLogs).values({
        employeeId: emp.id,
        date: todayStr,
        checkOutAt: new Date(),
        status: 'off_duty',
        hoursWorked: 8,
        notes: 'انصراف بأمر مباشر من المدير',
      });
    }
    const updatedList = await db.select().from(employees);
    broadcastOfficeEvent('employees:bulk_updated', updatedList);
    await createNotification({
      type: 'attendance',
      title: 'انتهاء الدوام اليومي',
      body: 'استلم جميع الموظفين أمر الانصراف، وتم حفظ حالة المهام الجارية وخروج الفريق من المقر.',
    });
    return {
      action: 'end_shift_all',
      message: 'تم إنهاء الدوام بأمان، وحفظ حالة المهام، وانصراف جميع الموظفين إلى خارج الشركة.',
    };
  }

  if (parsed.intent === 'agent_call') {
    const caller = parsed.callerSlug || 'salma';
    const target = parsed.targetSlug || 'mohamed';
    const result = await executeAgentToAgentCall({
      initiatorSlug: caller,
      targetSlug: target,
      purpose: commandText,
      moveTargetToManagerOffice: true,
      generateAudio: true,
    });
    return {
      action: 'agent_call',
      message: `تم تنفيذ اتصال داخلي بين ${result.call.initiator} و${result.call.target}: ${result.call.outcome}`,
      call: result.call,
      audio: result.audio,
    };
  }

  if (parsed.intent === 'summon_employee') {
    const targetEmp =
      allEmployees.find((e) => e.slug === parsed.targetSlug) ||
      allEmployees.find((e) => commandText.includes(e.nameAr)) ||
      allEmployees[1];

    if (!targetEmp || targetEmp.isTerminated) {
      return { action: 'error', message: 'الموظف المطلوب غير متاح أو مفصول.' };
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    await db
      .update(employees)
      .set({
        attendanceStatus: 'حاضر',
        status: 'متصل',
        targetX: OFFICE_ZONES.manager_office.x,
        targetY: OFFICE_ZONES.manager_office.y,
        locationZone: 'manager_office',
        updatedAt: new Date(),
      })
      .where(eq(employees.id, targetEmp.id));

    await db.insert(attendanceLogs).values({
      employeeId: targetEmp.id,
      date: todayStr,
      checkInAt: new Date(),
      status: 'present',
      notes: 'حضور فوري للمكتب بطلب من المدير',
    });

    const [fresh] = await db
      .select()
      .from(employees)
      .where(eq(employees.id, targetEmp.id));
    broadcastOfficeEvent('employee:updated', fresh);

    await createNotification({
      employeeId: targetEmp.id,
      type: 'attendance',
      title: `حضر ${targetEmp.nameAr} إلى المكتب`,
      body: `${targetEmp.nameAr} استلم طلبك، سجل الحضور، وهو الآن في مكتب المدير.`,
    });

    return {
      action: 'summon_employee',
      message: `استلم ${targetEmp.nameAr} الطلب، سجل وصوله، وتوجه إلى مكتب المدير.`,
    };
  }

  if (parsed.intent === 'start_meeting') {
    for (const emp of allEmployees) {
      if (emp.isTerminated || emp.attendanceStatus === 'غائب') continue;
      await moveEmployeeToZone(emp.id, 'meeting_room', 'في اجتماع');
    }
    return {
      action: 'start_meeting',
      message: 'تجمع الموظفون المتاحون في غرفة الاجتماعات.',
    };
  }

  // Default: Route directly if target employee was explicitly named, else smart route
  const targetEmp = parsed.targetSlug
    ? allEmployees.find((e) => e.slug === parsed.targetSlug && !e.isTerminated)
    : undefined;
  const created = await createAndRouteDailyTask(commandText, parsed.priority, {
    assignedEmployeeId: targetEmp?.id,
  });
  return {
    action: 'create_task',
    message: `تم استلام الأمر وتوجيهه فوراً إلى ${created.assigneeName}: ${created.task.title} (التنفيذ جارٍ في الخلفية الآن)`,
    task: created.task,
  };
}

function quickRouteEmployeeSlug(instruction: string): 'salma' | 'mohamed' | 'laila' | 'omar' | null {
  const txt = instruction.toLowerCase();
  if (/سلمى|salma/.test(txt)) return 'salma';
  if (/محمد|mohamed|برمجة|كود|موقع|تطبيق|خطأ|bug|api|react|html/.test(txt)) return 'mohamed';
  if (/ليلى|laila|بحث|تحليل|دراسة|معلومات|سوق|مقارنة/.test(txt)) return 'laila';
  if (/عمر|omar|عرض|باوربوينت|slides|مستند|تقرير|محتوى|كتابة|جدول|sheets/.test(txt)) return 'omar';
  return null;
}

export async function createAndRouteDailyTask(
  instruction: string,
  explicitPriority?: 'low' | 'medium' | 'high' | 'urgent',
  options?: {
    assignedEmployeeId?: number;
    isRecurring?: boolean;
    recurrenceIntervalMinutes?: number;
  },
) {
  const activeEmployees = (await db.select().from(employees)).filter((e) => !e.isTerminated);

  let assignedId = options?.assignedEmployeeId;
  let title = instruction.slice(0, 80);
  let priority = explicitPriority || 'medium';
  let collaboratorIds: number[] = [];

  if (!assignedId) {
    const fastSlug = quickRouteEmployeeSlug(instruction);
    if (fastSlug) {
      assignedId =
        activeEmployees.find((e) => e.slug === fastSlug)?.id || activeEmployees[0]?.id;
    } else {
      try {
        const routing = await runFastClassifier<{
          primarySlug: string;
          collaboratorSlugs: string[];
          title: string;
          priority: 'low' | 'medium' | 'high' | 'urgent';
        }>(
          `أنت سلمى المديرة التنفيذية في CalSync. صنف المهمة واختر أنسب موظف:
- salma: الإدارة، التنسيق، المراجعة، الاجتماعات.
- mohamed: البرمجة، المواقع، التطبيقات، إصلاح الأخطاء، الكود.
- laila: البحث، تحليل المعلومات، دراسة المشاريع، التقارير البحثية.
- omar: المحتوى، Google Docs، العروض التقديمية (PowerPoint/Slides)، الجداول، تنظيم المشاريع.`,
          instruction,
          {
            type: 'object',
            properties: {
              primarySlug: { type: 'string', enum: ['salma', 'mohamed', 'laila', 'omar'] },
              collaboratorSlugs: { type: 'array', items: { type: 'string' } },
              title: { type: 'string' },
              priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
            },
            required: ['primarySlug', 'collaboratorSlugs', 'title', 'priority'],
          },
        );

        const primary =
          activeEmployees.find((e) => e.slug === routing.primarySlug) || activeEmployees[0];
        assignedId = primary?.id;
        title = routing.title || title;
        priority = explicitPriority || routing.priority || 'medium';
        collaboratorIds = activeEmployees
          .filter((e) => routing.collaboratorSlugs?.includes(e.slug) && e.id !== assignedId)
          .map((e) => e.id);
      } catch {
        assignedId = activeEmployees[0]?.id;
      }
    }
  }

  const dueAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const [task] = await db
    .insert(tasks)
    .values({
      title,
      description: instruction,
      assignedEmployeeId: assignedId ?? null,
      collaboratorIds,
      priority,
      status: 'new',
      dueAt,
      isRecurring: Boolean(options?.isRecurring),
      recurrenceIntervalMinutes: options?.recurrenceIntervalMinutes ?? 1440,
    })
    .returning();

  await db.insert(taskSteps).values({
    taskId: task.id,
    employeeId: assignedId ?? null,
    stepType: 'routed',
    content: `تم استلام المهمة وتحديد الأولوية (${priority}) والبدء بالتنفيذ الفوري.`,
  });

  broadcastOfficeEvent('task:updated', task);

  const assignee = activeEmployees.find((e) => e.id === assignedId);
  // Trigger immediate background execution without blocking HTTP response
  void executeTaskById(task.id);

  return { task, assigneeName: assignee?.nameAr || 'الفريق' };
}

export async function executeTaskById(taskId: number): Promise<void> {
  if (activeTaskLocks.has(taskId)) return;
  activeTaskLocks.add(taskId);

  try {
    const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId));
    if (!task) return;
    if (
      task.status === 'completed' ||
      task.status === 'paused' ||
      task.status === 'waiting_approval'
    ) {
      return;
    }

    const [emp] = task.assignedEmployeeId
      ? await db.select().from(employees).where(eq(employees.id, task.assignedEmployeeId))
      : [];

    if (!emp || emp.isTerminated) {
      await db
        .update(tasks)
        .set({
          status: 'waiting_employee',
          resultSummary: 'الموظف المعين غير متاح أو مفصول — يرجى إعادة تعيين المهمة.',
          updatedAt: new Date(),
        })
        .where(eq(tasks.id, taskId));
      return;
    }

    // Check if task involves sensitive actions (delete, external email send, external share)
    const lowerDesc = `${task.title} ${task.description}`.toLowerCase();
    const isSensitive =
      /حذف|امسح|delete|أرسل إيميل|ابعت بريد|send email|شارك الملف خارج|share externally/.test(
        lowerDesc,
      );

    if (isSensitive && task.approvalStatus !== 'approved') {
      await db
        .update(tasks)
        .set({
          status: 'waiting_approval',
          requiresApproval: true,
          approvalStatus: 'pending',
          approvalPayload: {
            reason: 'تتضمن المهمة إجراءً حساساً (حذف/إرسال خارجي/مشاركة) يتطلب موافقة المدير.',
          },
          updatedAt: new Date(),
        })
        .where(eq(tasks.id, taskId));

      await db.insert(taskSteps).values({
        taskId: task.id,
        employeeId: emp.id,
        stepType: 'approval_requested',
        content: 'تم إيقاف التنفيذ مؤقتاً بانتظار موافقة المدير الصريحة على الإجراء الحساس.',
      });

      await createNotification({
        employeeId: emp.id,
        type: 'approval_required',
        title: `مطلوب موافقة المدير: ${task.title}`,
        body: `${emp.nameAr} يطلب موافقتك قبل تنفيذ إجراء حساس في هذه المهمة.`,
        actionRequired: true,
        relatedTaskId: task.id,
      });

      const [updated] = await db.select().from(tasks).where(eq(tasks.id, taskId));
      broadcastOfficeEvent('task:updated', updated);
      return;
    }

    // Move employee to desk and set status to working
    const deskZone = `desk_${emp.slug}` as keyof typeof OFFICE_ZONES;
    if (OFFICE_ZONES[deskZone]) {
      await moveEmployeeToZone(emp.id, deskZone, 'يعمل');
    }

    await db
      .update(tasks)
      .set({ status: 'in_progress', updatedAt: new Date() })
      .where(eq(tasks.id, taskId));
    broadcastOfficeEvent('task:updated', { ...task, status: 'in_progress' });

    await db.insert(taskSteps).values({
      taskId: task.id,
      employeeId: emp.id,
      stepType: 'started',
      content: `${emp.nameAr} بدأ العمل على المهمة باستخدام محرك ${emp.engine}.`,
    });

    // Retrieve isolated employee + shared company memories
    const relevantMemories = await searchSemanticMemories(task.description, emp.id, 5);
    const memoryContext = relevantMemories
      .map((m) => `- [${m.scope === 'company' ? 'ذاكرة الشركة' : 'ذاكرة الموظف'}] ${m.content}`)
      .join('\n');

    // Optional collaborator input (Agent-to-Agent collaboration)
    let collabSummary = '';
    if (task.collaboratorIds && task.collaboratorIds.length > 0) {
      const collabId = task.collaboratorIds[0];
      const [collabEmp] = await db
        .select()
        .from(employees)
        .where(eq(employees.id, collabId));
      if (collabEmp && !collabEmp.isTerminated) {
        const callRes = await executeAgentToAgentCall({
          initiatorSlug: emp.slug,
          targetSlug: collabEmp.slug,
          purpose: `مراجعة ومساعدة في مهمة: ${task.title}`,
          moveTargetToManagerOffice: false,
          generateAudio: false,
        });
        collabSummary = `\nمداخلة الزميل ${collabEmp.nameAr}: ${callRes.call.transcript[1]?.text || ''}`;
        await db.insert(taskSteps).values({
          taskId: task.id,
          employeeId: collabEmp.id,
          stepType: 'collaboration',
          content: `تعاون ${collabEmp.nameAr} مع ${emp.nameAr} عبر اتصال داخلي لدعم المهمة.`,
        });
      }
    }

    const keys = await getProviderKeys();
    const needsSearch =
      /بحث|ابحث|أفضل|تقنيات|سوق|دراسة|تقرير|research|analy/.test(lowerDesc);
    const wantsSlides = /عرض|باوربوينت|powerpoint|slides|تقديمي/.test(lowerDesc);
    const wantsSheet = /جدول|sheets|إكسل|excel|بيانات|مالية/.test(lowerDesc);
    const wantsDoc = /تقرير|مستند|docs|وثيقة|ملخص|مقال/.test(lowerDesc);
    const wantsDriveSearch = /drive|درايف|ملفات|مستندات/.test(lowerDesc);

    let driveContext = '';
    if (wantsDriveSearch && sessionWorkspaceToken && emp.canAccessWorkspace) {
      try {
        const files = await workspace.listDriveFiles(sessionWorkspaceToken, '', 10);
        driveContext =
          '\nملفات Google Drive المتاحة حالياً:\n' +
          files.map((f) => `- ${f.name} (${f.mimeType})`).join('\n');
      } catch (e) {
        driveContext = `\nملاحظة Drive: ${e instanceof Error ? e.message : 'تعذر الوصول'}`;
      }
    }

    const prompt = `المهمة المطلوبة: ${task.title}
التفاصيل: ${task.description}
${memoryContext ? `\nالذاكرة ذات الصلة:\n${memoryContext}` : ''}
${collabSummary}
${driveContext}

نفذ المهمة باحترافية كاملة وقدم المخرج النهائي باللغة العربية الواضحة والمنظمة (مع نقاط عملية ونتائج ملموسة).`;

    let outputText = '';
    let sources: Array<{ url: string; title?: string }> = [];
    const configuredEngine = (emp.engine as EngineProvider) || 'gemini';
    const hasConfiguredExternalKey =
      configuredEngine === 'gemini' ||
      (configuredEngine === 'nvidia' && Boolean(keys.nvidia)) ||
      (configuredEngine === 'groq' && Boolean(keys.groq)) ||
      (configuredEngine === 'openrouter' && Boolean(keys.openrouter));

    try {
      const effectiveEngine: EngineProvider = hasConfiguredExternalKey ? configuredEngine : 'gemini';
      const effectiveModel = hasConfiguredExternalKey ? emp.modelName : 'gemini-4-hydrogen';

      const res = await runEmployeeInference({
        engine: effectiveEngine,
        modelName: effectiveModel,
        systemInstruction: emp.personalityPrompt,
        prompt,
        useGoogleSearch: effectiveEngine === 'gemini' && needsSearch,
        providerKeys: keys,
      });
      outputText = res.text;
      sources = res.sources;

      if (!hasConfiguredExternalKey) {
        outputText = `[ملاحظة النظام: تم التنفيذ فعلياً عبر محرك Google Gemini مؤقتاً لأن مفتاح ${configuredEngine.toUpperCase()} غير مضبوط في الإعدادات]\n\n${outputText}`;
      }
    } catch (err) {
      // Honest failure reporting if execution still fails
      const msg = err instanceof Error ? err.message : 'فشل تنفيذ المهمة عبر محرك الذكاء الاصطناعي';
      await db
        .update(tasks)
        .set({
          status: 'failed',
          resultSummary: msg,
          updatedAt: new Date(),
        })
        .where(eq(tasks.id, taskId));
      await db.insert(taskSteps).values({
        taskId: task.id,
        employeeId: emp.id,
        stepType: 'failed',
        content: msg,
      });
      await createNotification({
        employeeId: emp.id,
        type: 'error',
        title: `تعثر تنفيذ مهمة: ${task.title}`,
        body: msg,
      });
      const [failedTask] = await db.select().from(tasks).where(eq(tasks.id, taskId));
      broadcastOfficeEvent('task:updated', failedTask);
      return;
    }

    // Real Google Workspace creation if manager has an active OAuth session token & employee has permission
    let driveFileUrl: string | null = null;
    let driveFileId: string | null = null;

    if (sessionWorkspaceToken && emp.canAccessWorkspace) {
      try {
        if (wantsSlides) {
          const slideStruct = await runFastClassifier<{
            slides: Array<{ heading: string; bullets: string[] }>;
          }>(
            'حول النص التالي إلى هيكل عرض تقديمي احترافي (4-6 شرائح).',
            outputText.slice(0, 4000),
            {
              type: 'object',
              properties: {
                slides: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      heading: { type: 'string' },
                      bullets: { type: 'array', items: { type: 'string' } },
                    },
                    required: ['heading', 'bullets'],
                  },
                },
              },
              required: ['slides'],
            },
          );
          const created = await workspace.createGoogleSlides(
            sessionWorkspaceToken,
            `CalSync — ${task.title}`,
            slideStruct.slides,
          );
          driveFileUrl = created.url;
          driveFileId = created.id;
        } else if (wantsSheet) {
          const created = await workspace.createGoogleSheet(
            sessionWorkspaceToken,
            `CalSync — ${task.title}`,
            [
              ['المهمة', 'المسؤول', 'التاريخ', 'الملخص'],
              [task.title, emp.nameAr, new Date().toISOString().slice(0, 10), outputText.slice(0, 600)],
            ],
          );
          driveFileUrl = created.url;
          driveFileId = created.id;
        } else if (wantsDoc || outputText.length > 500) {
          const created = await workspace.createGoogleDoc(
            sessionWorkspaceToken,
            `CalSync — ${task.title}`,
            `${task.title}\nإعداد: ${emp.nameAr} (${emp.roleAr})\n\n${outputText}`,
          );
          driveFileUrl = created.url;
          driveFileId = created.id;
        }
      } catch (wsErr) {
        await db.insert(taskSteps).values({
          taskId: task.id,
          employeeId: emp.id,
          stepType: 'workspace_note',
          content: `تم إنتاج النتيجة في النظام، ولم يتم الحفظ التلقائي في Google Drive (${wsErr instanceof Error ? wsErr.message : 'تأكد من صلاحية جلسة Google'}).`,
        });
      }
    }

    const citationText =
      sources.length > 0
        ? `\n\nالمصادر:\n${sources.map((s) => `- ${s.title || s.url}: ${s.url}`).join('\n')}`
        : '';

    await db
      .update(tasks)
      .set({
        status: 'completed',
        lastRunAt: new Date(),
        resultSummary: `${outputText}${citationText}`,
        driveFileUrl,
        driveFileId,
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, taskId));

    await db.insert(taskSteps).values({
      taskId: task.id,
      employeeId: emp.id,
      stepType: 'completed',
      content: driveFileUrl
        ? `تم إنجاز المهمة وحفظ الملف في Google Drive.`
        : `تم إنجاز المهمة وحفظ النتائج في قاعدة البيانات.`,
    });

    await db
      .update(employees)
      .set({
        status: 'متصل',
        completedTasksCount: emp.completedTasksCount + 1,
        achievementsCount: emp.achievementsCount + 1,
        updatedAt: new Date(),
      })
      .where(eq(employees.id, emp.id));

    await createNotification({
      employeeId: emp.id,
      type: 'task_completed',
      title: `انتهيت من: ${task.title}`,
      body: `${emp.nameAr}: انتهيت من تنفيذ المهمة بنجاح${driveFileUrl ? ' وحفظت الملف في Google Drive' : ''}.`,
      relatedTaskId: task.id,
    });

    await logAudit(emp.nameAr, 'task_completed', 'task', task.id, {
      driveFileUrl,
    });

    const [doneTask] = await db.select().from(tasks).where(eq(tasks.id, taskId));
    const [freshEmp] = await db.select().from(employees).where(eq(employees.id, emp.id));
    broadcastOfficeEvent('task:updated', doneTask);
    if (freshEmp) broadcastOfficeEvent('employee:updated', freshEmp);

    // Index semantic memories asynchronously after notifying completion
    void Promise.allSettled([
      addMemory(
        'employee',
        emp.id,
        'task_completed',
        `أنجزت مهمة "${task.title}": ${outputText.slice(0, 300)}`,
        4,
      ),
      addMemory(
        'company',
        null,
        'project_progress',
        `${emp.nameAr} أنجز "${task.title}"${driveFileUrl ? ` (${driveFileUrl})` : ''}.`,
        3,
      ),
    ]);
  } finally {
    activeTaskLocks.delete(taskId);
  }
}

export function startBackgroundEngine(): void {
  if (workerInterval) return;

  // Smoothly advance employee walking positions every 400ms
  movementInterval = setInterval(async () => {
    try {
      const list = await db.select().from(employees);
      for (const emp of list) {
        const dx = emp.targetX - emp.x;
        const dy = emp.targetY - emp.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.6) {
          const step = Math.min(dist, 3.2);
          const nx = Number((emp.x + (dx / dist) * step).toFixed(2));
          const ny = Number((emp.y + (dy / dist) * step).toFixed(2));
          const arrived = Math.hypot(emp.targetX - nx, emp.targetY - ny) <= 0.6;
          const nextStatus =
            arrived && emp.status === 'يتجه إلى المكتب' ? 'متصل' : emp.status;

          const [updated] = await db
            .update(employees)
            .set({
              x: arrived ? emp.targetX : nx,
              y: arrived ? emp.targetY : ny,
              status: nextStatus,
            })
            .where(eq(employees.id, emp.id))
            .returning();

          if (updated) {
            broadcastOfficeEvent('employee:moved', {
              id: updated.id,
              x: updated.x,
              y: updated.y,
              status: updated.status,
              locationZone: updated.locationZone,
            });
          }
        }
      }
    } catch {
      // Ignore transient tick errors
    }
  }, 450);

  // Autonomous Task Queue Worker (polls every 8 seconds even if browser is closed)
  workerInterval = setInterval(async () => {
    try {
      await ensureCompanySeeded();
      const pendingTasks = await db
        .select()
        .from(tasks)
        .where(eq(tasks.status, 'new'))
        .limit(3);

      for (const t of pendingTasks) {
        void executeTaskById(t.id);
      }

      // Check recurring tasks
      const recurring = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.isRecurring, true), eq(tasks.status, 'completed')));

      const now = Date.now();
      for (const rt of recurring) {
        const intervalMs = (rt.recurrenceIntervalMinutes ?? 1440) * 60 * 1000;
        const lastRun = rt.lastRunAt ? rt.lastRunAt.getTime() : 0;
        if (now - lastRun >= intervalMs) {
          await db
            .update(tasks)
            .set({ status: 'new', updatedAt: new Date() })
            .where(eq(tasks.id, rt.id));
        }
      }
    } catch (err) {
      console.error('Task worker tick error:', err);
    }
  }, 8000);

  // Office Life, Attendance & Social Scheduler (every 45 seconds)
  schedulerInterval = setInterval(async () => {
    try {
      const now = Date.now();
      if (now - lastSocialTickAt < 45000) return;
      lastSocialTickAt = now;

      const [schedSetting] = await db
        .select()
        .from(companySettings)
        .where(eq(companySettings.key, 'work_schedule'));
      const cfg = (schedSetting?.value ?? {}) as {
        socialEventsEnabled?: boolean;
        allowVirtualAbsences?: boolean;
      };
      if (cfg.socialEventsEnabled === false) return;

      const active = (await db.select().from(employees)).filter(
        (e) =>
          !e.isTerminated &&
          e.attendanceStatus !== 'غائب' &&
          e.attendanceStatus !== 'خارج الشركة' &&
          e.attendanceStatus !== 'في إجازة' &&
          e.status !== 'في مكالمة' &&
          e.status !== 'في اجتماع',
      );
      if (active.length === 0) return;

      // Grounded social transition: e.g. finished tasks -> brief coffee break -> back to desk
      const coffeeVisitor = active.find(
        (e) => e.locationZone === 'coffee_lounge' && e.status === 'في استراحة',
      );
      if (coffeeVisitor) {
        const deskZone = `desk_${coffeeVisitor.slug}` as keyof typeof OFFICE_ZONES;
        await moveEmployeeToZone(coffeeVisitor.id, deskZone, 'متصل');
        return;
      }

      // If someone recently completed work and isn't busy, take a realistic coffee break
      const idleCandidates = active.filter((e) => e.status === 'متصل');
      if (idleCandidates.length > 0 && Math.random() < 0.35) {
        const pick = idleCandidates[Math.floor(Math.random() * idleCandidates.length)];
        await moveEmployeeToZone(pick.id, 'coffee_lounge', 'في استراحة');
      }
    } catch (err) {
      console.error('Scheduler tick error:', err);
    }
  }, 45000);
}

export async function simulateVirtualShiftEvent(
  mode: 'morning_checkin' | 'virtual_absence_check' | 'end_of_day',
) {
  const all = await db.select().from(employees);
  const todayStr = new Date().toISOString().slice(0, 10);

  if (mode === 'morning_checkin') {
    for (const emp of all) {
      if (emp.isTerminated) continue;
      // Realistic arrival variance: Salma is always on time; small virtual chance of lateness or virtual absence
      const roll = emp.slug === 'salma' ? 0.99 : Math.random();
      if (roll < 0.12) {
        await db
          .update(employees)
          .set({
            attendanceStatus: 'غائب',
            status: 'غائب',
            absenceDays: emp.absenceDays + 1,
            targetX: OFFICE_ZONES.outside.x,
            targetY: OFFICE_ZONES.outside.y,
            locationZone: 'outside',
          })
          .where(eq(employees.id, emp.id));
        await db.insert(attendanceLogs).values({
          employeeId: emp.id,
          date: todayStr,
          status: 'absent',
          notes: 'غياب افتراضي ضمن جدول المحاكاة اليومي',
        });
        await createNotification({
          employeeId: all.find((x) => x.slug === 'salma')?.id,
          type: 'absence_alert',
          title: `تنبيه غياب افتراضي: ${emp.nameAr}`,
          body: `سلمى: أبلغك أن ${emp.nameAr} مسجل غائب في جدول الدوام الافتراضي اليوم. هل تود إعادة توزيع مهامه؟`,
          actionRequired: true,
        });
      } else {
        const isLate = roll < 0.28;
        const deskZone = `desk_${emp.slug}` as keyof typeof OFFICE_ZONES;
        await db
          .update(employees)
          .set({
            attendanceStatus: isLate ? 'متأخر' : 'حاضر',
            status: 'متصل',
            lateCount: isLate ? emp.lateCount + 1 : emp.lateCount,
            x: OFFICE_ZONES.entrance.x,
            y: OFFICE_ZONES.entrance.y,
            targetX: OFFICE_ZONES[deskZone]?.x ?? 50,
            targetY: OFFICE_ZONES[deskZone]?.y ?? 66,
            locationZone: deskZone,
          })
          .where(eq(employees.id, emp.id));

        await db.insert(attendanceLogs).values({
          employeeId: emp.id,
          date: todayStr,
          checkInAt: new Date(),
          status: isLate ? 'late' : 'present',
          notes: isLate ? 'تأخير افتراضي بسيط عن الموعد' : 'حضور في الموعد المحدد',
        });
      }
    }
  } else if (mode === 'virtual_absence_check') {
    const candidate = all.find(
      (e) => !e.isTerminated && e.slug !== 'salma' && e.attendanceStatus !== 'غائب',
    );
    if (candidate) {
      await db
        .update(employees)
        .set({
          attendanceStatus: 'غائب',
          status: 'غائب',
          absenceDays: candidate.absenceDays + 1,
          targetX: OFFICE_ZONES.outside.x,
          targetY: OFFICE_ZONES.outside.y,
          locationZone: 'outside',
        })
        .where(eq(employees.id, candidate.id));
      await db.insert(attendanceLogs).values({
        employeeId: candidate.id,
        date: todayStr,
        status: 'absent',
        notes: 'غياب افتراضي (محاكاة جدول الشركة)',
      });
      await createNotification({
        employeeId: all.find((x) => x.slug === 'salma')?.id,
        type: 'absence_alert',
        title: `غياب افتراضي: ${candidate.nameAr}`,
        body: `سلمى: ${candidate.nameAr} غائب اليوم في جدول الدوام الافتراضي. يمكنك إعادة توزيع مهامه فوراً.`,
        actionRequired: true,
      });
    }
  } else if (mode === 'end_of_day') {
    await processNaturalCommand('خلاص يا جماعة، انتهى الدوام، اطلعوا من الشركة');
    return;
  }

  const updated = await db.select().from(employees);
  broadcastOfficeEvent('employees:bulk_updated', updated);
}

export async function triggerEmployeeInitiative(employeeId: number) {
  const [emp] = await db.select().from(employees).where(eq(employees.id, employeeId));
  if (!emp || emp.isTerminated) return null;

  const [leave] = await db
    .insert(leaveRequests)
    .values({
      employeeId: emp.id,
      leaveDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      reason: 'طلب إجازة اعتيادية ليوم واحد بعد إنهاء المهام المسندة',
      status: 'pending',
    })
    .returning();

  await createNotification({
    employeeId: emp.id,
    type: 'leave_request',
    title: `طلب إجازة من ${emp.nameAr}`,
    body: `${emp.nameAr}: ممكن أطلب إجازة بكرة؟ أنهيت مهامي الحالية وسأكون متاحاً بعد الموافقة.`,
    actionRequired: true,
    relatedLeaveId: leave.id,
  });

  return leave;
}
