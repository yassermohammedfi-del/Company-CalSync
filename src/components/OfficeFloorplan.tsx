import React, { useState } from 'react';
import {
  MessageSquare,
  Phone,
  Users,
  CheckSquare,
  UserCheck,
  Send,
  Coffee,
  Briefcase,
  DoorOpen,
  X,
  Crown,
} from 'lucide-react';
import type { Employee } from '../types';
import { CharacterSprite } from './OfficeCharacters';

interface OfficeFloorplanProps {
  employees: Employee[];
  onChat: (emp: Employee) => void;
  onVoiceCall: (emp: Employee) => void;
  onStartMeeting: (emp: Employee) => void;
  onViewTasks: (emp: Employee) => void;
  onViewProfile: (emp: Employee) => void;
  onSendCommand: (command: string) => Promise<void>;
  isCommandRunning: boolean;
  commandFeedback: string | null;
}

const STATUS_COLOR_MAP: Record<string, string> = {
  متصل: 'text-emerald-700',
  يعمل: 'text-blue-700',
  'في اجتماع': 'text-indigo-700',
  'في استراحة': 'text-amber-700',
  'في مكالمة': 'text-violet-700',
  'يتجه إلى المكتب': 'text-blue-700',
  غائب: 'text-red-700',
  'في إجازة': 'text-slate-600',
  'خارج الشركة': 'text-slate-500',
};

const QUICK_COMMANDS = [
  'يا سلمى اتصلي بمحمد وخليه ييجي المكتب',
  'محمد، تعال المكتب الآن',
  'خلاص يا جماعة، انتهى الدوام، اطلعوا من الشركة',
  'ابحثوا عن أفضل تقنيات الذكاء الاصطناعي للمشاريع وجهزوا تقريراً',
];

const WORKSTATIONS = [
  {
    slug: 'salma',
    left: '4.5%',
    label: 'مكتب سلمى · Executive',
    screenTint: 'bg-indigo-500/80',
    accentBorder: 'border-indigo-200',
  },
  {
    slug: 'mohamed',
    left: '28%',
    label: 'مكتب محمد · Engineering',
    screenTint: 'bg-teal-500/80',
    accentBorder: 'border-teal-200',
  },
  {
    slug: 'laila',
    left: '51.5%',
    label: 'مكتب ليلى · Research',
    screenTint: 'bg-sky-500/80',
    accentBorder: 'border-sky-200',
  },
  {
    slug: 'omar',
    left: '75%',
    label: 'مكتب عمر · Projects',
    screenTint: 'bg-amber-500/80',
    accentBorder: 'border-amber-200',
  },
];

export const OfficeFloorplan: React.FC<OfficeFloorplanProps> = ({
  employees,
  onChat,
  onVoiceCall,
  onStartMeeting,
  onViewTasks,
  onViewProfile,
  onSendCommand,
  isCommandRunning,
  commandFeedback,
}) => {
  const [selectedEmpId, setSelectedEmpId] = useState<number | null>(null);
  const [managerSelected, setManagerSelected] = useState(false);
  const [commandInput, setCommandInput] = useState('');

  const selectedEmp = employees.find((e) => e.id === selectedEmpId) || null;

  const handleCommandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed || isCommandRunning) return;
    setCommandInput('');
    await onSendCommand(trimmed);
  };

  return (
    <div className="space-y-4">
      {/* Executive Command Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <form onSubmit={handleCommandSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            placeholder="أصدر أمراً تنفيذياً للفريق (مثال: يا سلمى اتصلي بمحمد وخليه ييجي المكتب، أو انتهى الدوام اطلعوا من الشركة)..."
            className="flex-1 h-11 px-3.5 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:bg-white transition-colors"
          />
          <button
            type="submit"
            disabled={isCommandRunning || !commandInput.trim()}
            className="h-11 px-5 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Send className="w-4 h-4" />
            <span>{isCommandRunning ? 'جاري التنفيذ...' : 'تنفيذ الأمر'}</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="font-medium text-slate-600">أوامر سريعة:</span>
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              onClick={() => onSendCommand(cmd)}
              disabled={isCommandRunning}
              className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors truncate max-w-[260px]"
            >
              {cmd}
            </button>
          ))}
        </div>

        {commandFeedback && (
          <div className="text-xs text-slate-800 bg-blue-50/70 border border-blue-200 rounded-lg px-3.5 py-2.5 font-medium">
            {commandFeedback}
          </div>
        )}
      </div>

      {/* Top-Down 2D Virtual Office Blueprint */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">المقر الافتراضي — CalSync HQ</h2>
            <p className="text-xs text-slate-500">
              منظور علوي تفاعلي ثنائي الأبعاد · اضغط على أي شخصية للمحادثة أو الاتصال أو عرض المهام
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-600 font-medium">
            <span>
              الحضور الفعلي:{' '}
              {
                employees.filter(
                  (e) =>
                    !e.isTerminated &&
                    e.attendanceStatus !== 'غائب' &&
                    e.attendanceStatus !== 'خارج الشركة',
                ).length
              }{' '}
              / {employees.length} + المدير (ياسر)
            </span>
          </div>
        </div>

        {/* 2D Architectural Studio Floorplan */}
        <div
          className="relative w-full h-[610px] sm:h-[650px] rounded-xl border-2 border-slate-300 overflow-hidden select-none shadow-inner"
          style={{
            backgroundColor: '#F4F1EA',
            backgroundImage:
              'linear-gradient(to right, rgba(120,113,108,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(120,113,108,0.08) 1px, transparent 1px)',
            backgroundSize: '32px 32px',
          }}
          onClick={() => {
            setSelectedEmpId(null);
            setManagerSelected(false);
          }}
        >
          {/* ZONE 1: Manager's Executive Suite (Yasser) */}
          <div
            className="absolute rounded-xl border-2 border-[#C7B299] shadow-sm overflow-hidden"
            style={{
              left: '2.5%',
              top: '3.5%',
              width: '30%',
              height: '36%',
              background:
                'repeating-linear-gradient(90deg, #EFE5D8 0px, #EFE5D8 26px, #E8DCCB 27px, #EFE5D8 28px)',
            }}
          >
            {/* Room Header */}
            <div className="px-3 py-2 flex items-center justify-between border-b border-[#D8C7B2]/80 bg-white/60 backdrop-blur-xs">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <Briefcase className="w-3.5 h-3.5 text-amber-700" />
                مكتب المدير · ياسر
              </span>
              <span className="text-[10px] font-semibold text-amber-800">Owner Suite</span>
            </div>

            {/* Wall bookshelf accent */}
            <div className="absolute top-10 left-3 w-16 h-3 rounded-sm bg-[#5C4033] border border-[#3E2723] flex items-center justify-around px-1">
              <span className="w-2 h-2 bg-amber-400/80 rounded-xs" />
              <span className="w-3 h-2 bg-sky-500/80 rounded-xs" />
              <span className="w-2 h-2 bg-emerald-400/80 rounded-xs" />
            </div>

            {/* Indoor Monstera Plant Top-Right Corner */}
            <div className="absolute top-10 right-3 w-7 h-7 rounded-full bg-emerald-700/90 border-2 border-[#9A6B4C] flex items-center justify-center shadow-xs">
              <div className="w-3.5 h-3.5 rounded-full bg-emerald-400/70" />
            </div>

            {/* Woven Executive Area Rug */}
            <div
              className="absolute left-1/2 top-[58%] -translate-x-1/2 -translate-y-1/2 w-[78%] h-[54%] rounded-lg border border-[#C6B197]"
              style={{
                background:
                  'radial-gradient(circle at center, #DFD3C3 0%, #D4C3AE 100%)',
              }}
            />

            {/* Yasser Seated Character + Walnut Executive Desk */}
            <div
              onClick={(e) => {
                e.stopPropagation();
                setSelectedEmpId(null);
                setManagerSelected((v) => !v);
              }}
              className="absolute left-1/2 top-[56%] -translate-x-1/2 -translate-y-1/2 flex flex-col items-center cursor-pointer z-20 group"
            >
              {/* Leather Executive Chair Backrest & Yasser Sitting */}
              <div className="relative flex flex-col items-center">
                <div className="w-9 h-3 rounded-t-lg bg-[#1E293B] border border-slate-700 -mb-3 shadow-xs" />
                <CharacterSprite
                  slug="yasser"
                  status="متصل"
                  isSeated
                  selected={managerSelected}
                  size={52}
                />
              </div>

              {/* Mahogany Executive Desk in front of Yasser */}
              <div className="-mt-2 w-32 h-9 rounded-md bg-gradient-to-b from-[#6D4C3D] to-[#4E342E] border border-[#3E2723] shadow-md flex items-center justify-between px-2.5 relative">
                {/* Dual Ultrawide Monitors */}
                <div className="w-9 h-2 rounded-xs bg-slate-900 border border-sky-400/70 shadow-[0_0_6px_rgba(56,189,248,0.45)]" />
                {/* Brass Desk Lamp */}
                <div className="w-2.5 h-2.5 rounded-full bg-amber-300 border border-amber-600 shadow-[0_0_8px_rgba(251,191,36,0.75)]" />
                <div className="w-7 h-2 rounded-xs bg-slate-900 border border-emerald-400/70" />
              </div>

              {/* Manager Label */}
              <div className="mt-1 px-2.5 py-0.5 rounded-md bg-slate-900 text-white text-center shadow-xs">
                <div className="text-[11px] font-bold flex items-center justify-center gap-1">
                  <Crown className="w-3 h-3 text-amber-400" />
                  <span>ياسر · المدير العام</span>
                </div>
                <div className="text-[9px] text-emerald-300">متصل · يدير الشركة</div>
              </div>
            </div>
          </div>

          {/* ZONE 2: Glass-Walled Meeting Room */}
          <div
            className="absolute rounded-xl border-2 border-slate-300 bg-white/85 shadow-sm overflow-hidden"
            style={{ left: '34.5%', top: '3.5%', width: '32%', height: '36%' }}
          >
            <div className="px-3 py-2 flex items-center justify-between border-b border-slate-200 bg-slate-50/90">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <Users className="w-3.5 h-3.5 text-indigo-600" />
                غرفة الاجتماعات
              </span>
              <span className="text-[10px] text-slate-500">Meet & Sync</span>
            </div>

            {/* Wall Presentation Screen */}
            <div className="mx-auto mt-2 w-24 h-2 rounded-full bg-slate-800 border border-indigo-400/60 shadow-[0_2px_6px_rgba(99,102,241,0.25)]" />

            {/* Conference Table & Chairs */}
            <div className="relative mx-auto mt-7 w-40 h-20 rounded-full bg-gradient-to-b from-[#E7D8C9] to-[#D6C2AE] border-2 border-[#B09B86] shadow-sm flex items-center justify-center">
              {/* Table runner / speakerphone puck */}
              <div className="w-20 h-7 rounded-full border border-[#B8A38E]/60 bg-white/40 flex items-center justify-center">
                <div className="w-4 h-4 rounded-full bg-slate-800 border border-blue-400/70" />
              </div>

              {/* 6 Ergonomic Top-Down Chairs */}
              <div className="absolute -top-3 left-8 w-6 h-3 rounded-t-md bg-slate-700" />
              <div className="absolute -top-3 right-8 w-6 h-3 rounded-t-md bg-slate-700" />
              <div className="absolute -bottom-3 left-8 w-6 h-3 rounded-b-md bg-slate-700" />
              <div className="absolute -bottom-3 right-8 w-6 h-3 rounded-b-md bg-slate-700" />
              <div className="absolute top-1/2 -translate-y-1/2 -left-3 w-3 h-6 rounded-l-md bg-slate-700" />
              <div className="absolute top-1/2 -translate-y-1/2 -right-3 w-3 h-6 rounded-r-md bg-slate-700" />
            </div>

            {/* Corner plant */}
            <div className="absolute bottom-2.5 right-3 w-6 h-6 rounded-full bg-emerald-600/85 border-2 border-stone-400" />
          </div>

          {/* ZONE 3: Coffee & Break Lounge */}
          <div
            className="absolute rounded-xl border-2 border-[#D6CFC2] shadow-sm overflow-hidden"
            style={{
              left: '68.5%',
              top: '3.5%',
              width: '29%',
              height: '36%',
              backgroundImage:
                'radial-gradient(rgba(168,162,158,0.16) 1px, transparent 1px)',
              backgroundSize: '14px 14px',
              backgroundColor: '#FAF6EE',
            }}
          >
            <div className="px-3 py-2 flex items-center justify-between border-b border-[#E7DFD2] bg-white/70">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <Coffee className="w-3.5 h-3.5 text-amber-700" />
                ركن القهوة والاستراحة
              </span>
              <span className="text-[10px] text-amber-800">Espresso Bar</span>
            </div>

            {/* Espresso Bar Counter */}
            <div className="mx-3 mt-2.5 h-8 rounded-lg bg-[#4A3525] border border-[#322217] flex items-center justify-between px-3 shadow-xs">
              {/* Espresso Machine */}
              <div className="flex items-center gap-1.5">
                <div className="w-6 h-5 rounded-xs bg-slate-300 border border-slate-500 flex items-center justify-center">
                  <div className="w-2 h-2 rounded-full bg-red-500" />
                </div>
                <div className="w-3 h-3 rounded-full bg-white border border-amber-700" />
                <div className="w-3 h-3 rounded-full bg-white border border-amber-700" />
              </div>
              <span className="text-[9px] text-amber-200 font-medium">ركن الباريستا</span>
            </div>

            {/* Cozy Lounge Sofa + Bistro Table */}
            <div className="mt-5 px-4 flex items-center justify-around">
              {/* Curved Plush Sofa */}
              <div className="w-20 h-11 rounded-xl bg-[#5C7C72] border-2 border-[#3E5850] shadow-xs flex flex-col justify-end p-1">
                <div className="flex gap-1">
                  <div className="flex-1 h-4 rounded bg-[#73968B]" />
                  <div className="flex-1 h-4 rounded bg-[#73968B]" />
                </div>
              </div>

              {/* Round Wooden Bistro Coffee Table */}
              <div className="w-12 h-12 rounded-full bg-[#C89D7C] border-2 border-[#9A7152] shadow-xs flex items-center justify-center gap-1">
                <div className="w-2.5 h-2.5 rounded-full bg-white border border-amber-900" />
                <div className="w-2.5 h-2.5 rounded-full bg-white border border-amber-900" />
              </div>
            </div>

            {/* Lush Lounge Plant */}
            <div className="absolute bottom-2.5 left-3 w-7 h-7 rounded-full bg-emerald-700/90 border-2 border-amber-800/70 flex items-center justify-center">
              <div className="w-3 h-3 rounded-full bg-emerald-300/75" />
            </div>
          </div>

          {/* Central Architectural Corridor */}
          <div
            className="absolute border-y border-dashed border-stone-300 bg-[#EDE9DF]/75 flex items-center justify-center"
            style={{ left: '2.5%', top: '41.5%', width: '95%', height: '8.5%' }}
          >
            <span className="text-[11px] font-medium text-stone-500 tracking-wide">
              الممر الرئيسي ومساحة الحركة بين الغرف والمكاتب
            </span>
          </div>

          {/* ZONE 4: Four Styled Employee Workstations */}
          {WORKSTATIONS.map((desk) => (
            <div
              key={desk.slug}
              className={`absolute rounded-xl border-2 ${desk.accentBorder} bg-white/95 p-2.5 flex flex-col justify-between shadow-xs`}
              style={{ left: desk.left, top: '52.5%', width: '20.5%', height: '29%' }}
            >
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-800 border-b border-slate-100 pb-1">
                <span className="truncate">{desk.label}</span>
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600/80 shrink-0" title="نبات مكتبي" />
              </div>

              {/* Stylized Top-Down Oak Workstation Desk + Dual Glowing Monitors */}
              <div className="mx-auto w-[86%] flex flex-col items-center">
                {/* Desk surface */}
                <div className="w-full h-11 rounded-lg bg-gradient-to-b from-[#DFCBB5] to-[#CCB296] border border-[#B09477] shadow-xs flex flex-col items-center justify-between py-1.5 px-2">
                  {/* Dual glowing monitors */}
                  <div className="flex items-center gap-1.5">
                    <div className={`w-8 h-2 rounded-xs bg-slate-900 border border-slate-700 flex items-center justify-center`}>
                      <div className={`w-6 h-0.5 ${desk.screenTint}`} />
                    </div>
                    <div className={`w-8 h-2 rounded-xs bg-slate-900 border border-slate-700 flex items-center justify-center`}>
                      <div className={`w-6 h-0.5 ${desk.screenTint}`} />
                    </div>
                  </div>
                  {/* Keyboard + Mousepad */}
                  <div className="flex items-center gap-1.5">
                    <div className="w-7 h-1.5 rounded-xs bg-slate-700/80" />
                    <div className="w-2 h-2 rounded-xs bg-slate-600/70" />
                  </div>
                </div>
                {/* Office chair waiting below desk */}
                <div className="w-8 h-3 -mt-1 rounded-b-lg bg-slate-700 border border-slate-800" />
              </div>

              <div className="h-1" />
            </div>
          ))}

          {/* ZONE 5: Welcoming Company Entrance & Lobby */}
          <div
            className="absolute rounded-t-xl border-2 border-b-0 border-slate-300 bg-gradient-to-b from-white to-stone-100 px-5 py-2.5 flex items-center justify-between shadow-sm"
            style={{ left: '31%', top: '84.5%', width: '38%', height: '15.5%' }}
          >
            {/* Left lobby planter */}
            <div className="w-7 h-7 rounded-full bg-emerald-700 border-2 border-stone-500 flex items-center justify-center shrink-0">
              <div className="w-3 h-3 rounded-full bg-emerald-300/80" />
            </div>

            <div className="flex flex-col items-center gap-1">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <DoorOpen className="w-4 h-4 text-blue-600" />
                <span>مدخل الشركة · Reception</span>
              </div>
              {/* Custom CalSync Door Mat & Sliding Glass Doors */}
              <div className="px-4 py-0.5 rounded bg-slate-900 text-white text-[10px] font-display tracking-widest uppercase">
                CalSync
              </div>
              <div className="w-32 h-1.5 rounded-full bg-sky-300/80 border border-sky-400" />
            </div>

            {/* Right lobby planter */}
            <div className="w-7 h-7 rounded-full bg-emerald-700 border-2 border-stone-500 flex items-center justify-center shrink-0">
              <div className="w-3 h-3 rounded-full bg-emerald-300/80" />
            </div>
          </div>

          {/* Animated Custom Illustrated AI Employee Characters */}
          {employees.map((emp) => {
            const isOutside =
              emp.y > 97 ||
              emp.attendanceStatus === 'خارج الشركة' ||
              emp.attendanceStatus === 'غائب' ||
              emp.isTerminated;
            const clampedY = Math.min(90, Math.max(12, emp.y));
            const clampedX = Math.min(91, Math.max(9, emp.x));
            const statusColor = STATUS_COLOR_MAP[emp.status] || 'text-slate-700';
            const isMoving = Math.hypot(emp.targetX - emp.x, emp.targetY - emp.y) > 1.2;
            const isSeatedAtDesk =
              !isMoving && emp.locationZone === `desk_${emp.slug}`;

            return (
              <div
                key={emp.id}
                onClick={(e) => {
                  e.stopPropagation();
                  setManagerSelected(false);
                  setSelectedEmpId(emp.id === selectedEmpId ? null : emp.id);
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer transition-all duration-500 ease-out z-20 group"
                style={{
                  left: `${clampedX}%`,
                  top: `${clampedY}%`,
                  opacity: isOutside ? 0.45 : 1,
                }}
              >
                <div className="flex flex-col items-center">
                  <CharacterSprite
                    slug={emp.slug}
                    status={emp.status}
                    isMoving={isMoving}
                    isSeated={isSeatedAtDesk}
                    selected={selectedEmpId === emp.id}
                    size={56}
                  />

                  {/* Under-Character Card (Name, Role, Attendance, Activity) */}
                  <div className="mt-0.5 px-2.5 py-1 rounded-md bg-white/95 border border-slate-200 text-center min-w-[118px] max-w-[156px] shadow-xs">
                    <div className="text-xs font-bold text-slate-900 truncate">{emp.nameAr}</div>
                    <div className="text-[10px] text-slate-500 truncate">{emp.roleAr}</div>
                    <div className="text-[10px] font-medium flex items-center justify-center gap-1 mt-0.5 truncate">
                      <span className="text-slate-600">{emp.attendanceStatus}</span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className={statusColor}>{emp.status}</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Manager Selected Info Popover */}
          {managerSelected && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-3 left-3 sm:left-4 sm:bottom-4 w-72 bg-white border border-slate-200 rounded-xl p-3.5 shadow-lg z-30"
            >
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <CharacterSprite slug="yasser" status="متصل" size={40} />
                  <div>
                    <div className="text-sm font-bold text-slate-900">ياسر</div>
                    <div className="text-[11px] text-amber-700 font-medium">
                      المدير العام ومالك شركة CalSync
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setManagerSelected(false)}
                  className="p-1 rounded-md text-slate-400 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                أنت صاحب الصلاحيات الكاملة داخل المقر الافتراضي. يمكنك تكليف أي موظف أو بدء اجتماع أو مكالمة صوتية مباشرة من هنا.
              </p>
            </div>
          )}

          {/* Contextual 5-Action Employee Menu */}
          {selectedEmp && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:bottom-4 sm:w-72 bg-white border border-slate-200 rounded-xl p-3.5 shadow-lg z-30"
            >
              <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-slate-100">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CharacterSprite
                    slug={selectedEmp.slug}
                    status={selectedEmp.status}
                    size={40}
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {selectedEmp.nameAr}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {selectedEmp.roleAr}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEmpId(null)}
                  className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onChat(selectedEmp);
                    setSelectedEmpId(null);
                  }}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors text-right"
                >
                  <MessageSquare className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>محادثة كتابية خاصة</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onVoiceCall(selectedEmp);
                    setSelectedEmpId(null);
                  }}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors text-right"
                >
                  <Phone className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>مكالمة صوتية مباشرة</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onStartMeeting(selectedEmp);
                    setSelectedEmpId(null);
                  }}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors text-right"
                >
                  <Users className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>بدء اجتماع</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onViewTasks(selectedEmp);
                    setSelectedEmpId(null);
                  }}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors text-right"
                >
                  <CheckSquare className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>عرض المهام ({selectedEmp.completedTasksCount} مكتملة)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onViewProfile(selectedEmp);
                    setSelectedEmpId(null);
                  }}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors text-right"
                >
                  <UserCheck className="w-4 h-4 text-slate-600 shrink-0" />
                  <span>عرض الملف الشخصي والرواتب</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
