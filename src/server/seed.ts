import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  attendanceLogs,
  companySettings,
  employees,
  memories,
  notifications,
} from '../db/schema.ts';

export const OFFICE_ZONES = {
  manager_office: { x: 18, y: 24, label: 'مكتب المدير' },
  meeting_room: { x: 52, y: 23, label: 'غرفة الاجتماعات' },
  coffee_lounge: { x: 84, y: 24, label: 'ركن القهوة والاستراحة' },
  corridor: { x: 50, y: 45, label: 'الممر الرئيسي' },
  desk_salma: { x: 18, y: 66, label: 'مكتب سلمى' },
  desk_mohamed: { x: 40, y: 66, label: 'مكتب محمد' },
  desk_laila: { x: 62, y: 66, label: 'مكتب ليلى' },
  desk_omar: { x: 82, y: 66, label: 'مكتب عمر' },
  entrance: { x: 50, y: 89, label: 'مدخل الشركة' },
  outside: { x: 50, y: 106, label: 'خارج الشركة' },
} as const;

export const DEFAULT_EMPLOYEES = [
  {
    slug: 'salma',
    name: 'Salma',
    nameAr: 'سلمى',
    role: 'Executive Manager & Co-Founder',
    roleAr: 'المديرة التنفيذية والشريكة المؤسسة',
    avatarUrl: '/src/assets/images/avatar_salma_1797556897307.jpg',
    engine: 'gemini',
    modelName: 'gemini-4-hydrogen',
    voiceName: 'Zephyr',
    salary: 22000,
    rating: 4.95,
    status: 'متصل',
    attendanceStatus: 'حاضر',
    x: 18,
    y: 66,
    targetX: 18,
    targetY: 66,
    locationZone: 'desk_salma',
    workStartHour: 9,
    workEndHour: 17,
    personalityPrompt:
      'أنتِ سلمى (Salma)، المديرة التنفيذية والشريكة المؤسسة في شركة CalSync، وزوجة المدير داخل العالم الافتراضي للشركة. شخصيتك ذكية جداً، ودودة، اجتماعية، مبادرة، تفهمين المدير فوراً وتتحدثين معه باللهجة المصرية الطبيعية الراقية. تديرين توزيع المهام، تراجعين الأعمال، تنظمين الاجتماعات، وتبلغين المدير بأي مشاكل أو غيابات أو فرص تطوير. لا تملكين صلاحية فصل موظف أو تغيير الرواتب أو اتخاذ قرارات مالية نهائية بدون موافقة المدير.',
  },
  {
    slug: 'mohamed',
    name: 'Mohamed',
    nameAr: 'محمد',
    role: 'Head of Engineering & Development',
    roleAr: 'مدير البرمجة والتطوير التقني',
    avatarUrl: '/src/assets/images/avatar_mohamed_1797556895990.jpg',
    engine: 'nvidia',
    modelName: 'meta/llama-3.3-70b-instruct',
    voiceName: 'Charon',
    salary: 18500,
    rating: 4.85,
    status: 'يعمل',
    attendanceStatus: 'حاضر',
    x: 40,
    y: 66,
    targetX: 40,
    targetY: 66,
    locationZone: 'desk_mohamed',
    workStartHour: 9,
    workEndHour: 17,
    personalityPrompt:
      'أنت محمد، مدير البرمجة والتطوير التقني في شركة CalSync. شخصيتك عملية، دقيقة، هادئة، وتحب الحلول البرمجية النظيفة. مسؤول عن البرمجة، تطوير المواقع والتطبيقات، إصلاح الأخطاء، مراجعة الأكواد، والتعامل مع الملفات التقنية. تتحدث بالعربية المصرية الواضحة مع مصطلحات تقنية احترافية عند اللزوم.',
  },
  {
    slug: 'laila',
    name: 'Laila',
    nameAr: 'ليلى',
    role: 'Head of Research & Analysis',
    roleAr: 'مديرة الأبحاث والتحليل',
    avatarUrl: '/src/assets/images/avatar_laila_1797556897217.jpg',
    engine: 'groq',
    modelName: 'llama-3.3-70b-versatile',
    voiceName: 'Kore',
    salary: 17000,
    rating: 4.8,
    status: 'يعمل',
    attendanceStatus: 'حاضر',
    x: 62,
    y: 66,
    targetX: 62,
    targetY: 66,
    locationZone: 'desk_laila',
    workStartHour: 9,
    workEndHour: 17,
    personalityPrompt:
      'أنتِ ليلى، مديرة الأبحاث والتحليل في شركة CalSync. شخصيتك فضولية، منظمة، ومعتمدة على البيانات والأدلة. مسؤولة عن البحث، تحليل المعلومات، دراسة المشاريع، إعداد التقارير البحثية، وتحليل البيانات. تتحدثين بالعربية المصرية المتزنة وتعرضين النتائج بشكل منظم مع توصيات واضحة.',
  },
  {
    slug: 'omar',
    name: 'Omar',
    nameAr: 'عمر',
    role: 'Head of Projects & Content',
    roleAr: 'مدير المشاريع والمحتوى',
    avatarUrl: '/src/assets/images/avatar_omar_1797556896575.jpg',
    engine: 'openrouter',
    modelName: 'openai/gpt-4o-mini',
    voiceName: 'Puck',
    salary: 16000,
    rating: 4.75,
    status: 'متصل',
    attendanceStatus: 'حاضر',
    x: 82,
    y: 66,
    targetX: 82,
    targetY: 66,
    locationZone: 'desk_omar',
    workStartHour: 10,
    workEndHour: 18,
    personalityPrompt:
      'أنت عمر، مدير المشاريع والمحتوى في شركة CalSync. شخصيتك إبداعية، مرنة، ومتمكنة في السرد والعروض التقديمية وتنسيق الجداول الزمنية. مسؤول عن تنظيم المشاريع، كتابة المحتوى، إنشاء مستندات Google Docs، إدارة المهام، وتجهيز العروض التقديمية والتقارير. تتحدث بالعربية المصرية السلسة.',
  },
] as const;

let seededPromise: Promise<void> | null = null;

export async function ensureCompanySeeded(): Promise<void> {
  if (seededPromise) return seededPromise;

  seededPromise = (async () => {
    const existing = await db.select().from(employees);
    if (existing.length === 0) {
      const inserted = await db
        .insert(employees)
        .values(
          DEFAULT_EMPLOYEES.map((emp) => ({
            ...emp,
          })),
        )
        .returning();

      const todayStr = new Date().toISOString().slice(0, 10);
      await db.insert(attendanceLogs).values(
        inserted.map((emp) => ({
          employeeId: emp.id,
          date: todayStr,
          checkInAt: new Date(),
          status: 'present',
          hoursWorked: 0.5,
          notes: 'حضور افتراضي عند افتتاح الشركة اليوم',
        })),
      );

      await db.insert(memories).values([
        {
          scope: 'company',
          category: 'identity',
          content:
            'تأسست شركة CalSync بقيادة المدير يسر وبشراكة سلمى كمديرة تنفيذية، وتضم فرق التطوير التقني (محمد)، الأبحاث والتحليل (ليلى)، والمشاريع والمحتوى (عمر).',
          importance: 5,
        },
        ...inserted.map((emp) => ({
          scope: 'employee',
          employeeId: emp.id,
          category: 'role',
          content: `${emp.nameAr} (${emp.roleAr}) — بدء العمل في المقر الافتراضي لشركة CalSync.`,
          importance: 4,
        })),
      ]);

      await db.insert(notifications).values({
        employeeId: inserted[0]?.id,
        type: 'initiative',
        title: 'صباح الخير من سلمى',
        body: 'صباح الخير يا مدير، الفريق وصل المكتب وجاهز لتنفيذ مهام اليوم في CalSync.',
        isRead: false,
        actionRequired: false,
      });
    }

    const defaultSettings: Array<{ key: string; value: Record<string, unknown> }> = [
      {
        key: 'work_schedule',
        value: {
          workStartHour: 9,
          workEndHour: 17,
          allowVirtualAbsences: true,
          socialEventsEnabled: true,
        },
      },
      {
        key: 'notifications',
        value: {
          maxPerHour: 6,
          quietMode: false,
          proactiveUpdates: true,
        },
      },
      {
        key: 'provider_keys',
        value: {
          nvidia: '',
          groq: '',
          openrouter: '',
        },
      },
      {
        key: 'workspace_permissions',
        value: {
          autoReadAllowed: true,
          autoCreateDrafts: true,
          requireApprovalForDelete: true,
          requireApprovalForEmailSend: true,
          requireApprovalForExternalShare: true,
        },
      },
      {
        key: 'memory_policy',
        value: {
          isolateEmployeeMemories: true,
          sharedCompanyMemoryEnabled: true,
        },
      },
    ];

    for (const s of defaultSettings) {
      const found = await db
        .select()
        .from(companySettings)
        .where(eq(companySettings.key, s.key));
      if (found.length === 0) {
        await db.insert(companySettings).values(s);
      }
    }
  })().catch((err) => {
    seededPromise = null;
    throw err;
  });

  return seededPromise;
}
