import React, { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Trash2,
  X
} from 'lucide-react';
import { db } from '../db/database';
import type { WorkoutSession } from '../types';
import {
  downloadTextFile,
  formatDateISO,
  formatDurationHM,
  generateMarkdownReport,
  summarizeEntryPerformance
} from '../utils/export';
import { useBackHandler } from '../utils/backStack';

interface HistoryTabProps {
  sessions: WorkoutSession[];
}

export const HistoryTab: React.FC<HistoryTabProps> = ({ sessions }) => {
  // Calendar state
  const now = new Date();
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth()); // 0-11
  const [calExpanded, setCalExpanded] = useState(true);
  const [selectedDateISO, setSelectedDateISO] = useState<string | null>(null);
  const [monthJumpOpen, setMonthJumpOpen] = useState(false);

  // Expanded session detail
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

  // Export Markdown modal
  const [exportOpen, setExportOpen] = useState(false);
  const [exportRange, setExportRange] = useState<number | 'all'>(30);
  const [includePrompt, setIncludePrompt] = useState(true);
  const [copied, setCopied] = useState(false);

  useBackHandler(monthJumpOpen, () => setMonthJumpOpen(false), 15);
  useBackHandler(exportOpen, () => setExportOpen(false), 25);

  const sortedSessions = useMemo(
    () => [...sessions].sort((a, b) => b.startedAt - a.startedAt),
    [sessions]
  );

  const dateCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) {
      const k = formatDateISO(s.startedAt);
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  }, [sessions]);

  const monthPrefix = `${calYear}-${String(calMonth + 1).padStart(2, '0')}`;
  const visibleLogs = useMemo(() => {
    return sortedSessions.filter((s) => {
      const iso = formatDateISO(s.startedAt);
      if (selectedDateISO) return iso === selectedDateISO;
      return iso.startsWith(monthPrefix);
    });
  }, [sortedSessions, monthPrefix, selectedDateISO]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(calYear, calMonth, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [calYear, calMonth]);

  const shiftMonth = (delta: number) => {
    const d = new Date(calYear, calMonth + delta, 1);
    setCalYear(d.getFullYear());
    setCalMonth(d.getMonth());
    setSelectedDateISO(null);
  };

  const reportMarkdown = useMemo(
    () => (exportOpen ? generateMarkdownReport(sessions, exportRange, includePrompt) : ''),
    [exportOpen, sessions, exportRange, includePrompt]
  );

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(reportMarkdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = reportMarkdown;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="px-4 pt-3 pb-28 max-w-lg mx-auto space-y-4 safe-top">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">训练历史</h1>
        <button
          type="button"
          onClick={() => setExportOpen(true)}
          className="px-3.5 py-2 rounded-xl bg-[#C8FF00]/12 border border-[#C8FF00]/40 text-[#C8FF00] text-xs font-bold inline-flex items-center gap-1.5 active:scale-95 transition"
        >
          <FileText className="w-3.5 h-3.5" /> 导出 AI 报告
        </button>
      </div>

      {/* Full Monthly Calendar */}
      <div className="rounded-2xl bg-[#141418] border border-[#22222A] p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="p-1.5 rounded-lg hover:bg-[#1E1E26] text-[#A1A1AA]"
              aria-label="上个月"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMonthJumpOpen((v) => !v)}
              className="px-2 py-1 rounded-lg hover:bg-[#1E1E26] text-sm font-bold font-mono inline-flex items-center gap-1.5"
            >
              <Calendar className="w-3.5 h-3.5 text-[#C8FF00]" />
              {calYear}年{calMonth + 1}月
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="p-1.5 rounded-lg hover:bg-[#1E1E26] text-[#A1A1AA]"
              aria-label="下个月"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono text-[#C8FF00]">
              本月{' '}
              {sortedSessions.filter((s) => formatDateISO(s.startedAt).startsWith(monthPrefix)).length}{' '}
              练
            </span>
            <button
              type="button"
              onClick={() => setCalExpanded((e) => !e)}
              className="text-[#71717A] hover:text-[#E4E4E7]"
            >
              {calExpanded ? '收起' : '展开'}
            </button>
          </div>
        </div>

        {/* Quick Year / Month Jumper */}
        {monthJumpOpen && (
          <div className="p-2.5 rounded-xl bg-[#09090B] border border-[#22222A] space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <button
                type="button"
                onClick={() => setCalYear((y) => y - 1)}
                className="px-2.5 py-1 rounded-lg bg-[#141418] text-[#A1A1AA]"
              >
                ‹ {calYear - 1}
              </button>
              <span className="font-bold text-[#F4F4F5]">{calYear} 年</span>
              <button
                type="button"
                onClick={() => setCalYear((y) => y + 1)}
                className="px-2.5 py-1 rounded-lg bg-[#141418] text-[#A1A1AA]"
              >
                {calYear + 1} ›
              </button>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {Array.from({ length: 12 }, (_, m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setCalMonth(m);
                    setSelectedDateISO(null);
                    setMonthJumpOpen(false);
                  }}
                  className={`py-1.5 rounded-lg text-xs font-mono font-semibold ${
                    m === calMonth
                      ? 'bg-[#C8FF00] text-[#09090B]'
                      : 'bg-[#141418] text-[#A1A1AA]'
                  }`}
                >
                  {m + 1}月
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Calendar Grid */}
        {calExpanded && (
          <div>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-mono text-[#71717A] mb-1.5">
              {['一', '二', '三', '四', '五', '六', '日'].map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1 text-center">
              {calendarCells.map((day, idx) => {
                if (!day) return <div key={idx} />;
                const iso = `${monthPrefix}-${String(day).padStart(2, '0')}`;
                const hasWorkout = (dateCounts.get(iso) ?? 0) > 0;
                const isSelected = selectedDateISO === iso;
                const isToday = iso === formatDateISO(Date.now());
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() =>
                      setSelectedDateISO((prev) => (prev === iso ? null : iso))
                    }
                    className={`py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 transition ${
                      isSelected
                        ? 'bg-[#C8FF00] text-[#09090B] font-bold'
                        : isToday
                        ? 'bg-[#1E1E26] border border-[#C8FF00]/50 text-[#F4F4F5]'
                        : 'bg-[#0E0E12] text-[#A1A1AA] hover:bg-[#1A1A22]'
                    }`}
                  >
                    <span className="text-xs font-mono tabular-nums">{day}</span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        hasWorkout
                          ? isSelected
                            ? 'bg-[#09090B]'
                            : 'bg-[#C8FF00]'
                          : 'bg-transparent'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
            {selectedDateISO && (
              <div className="mt-2.5 flex items-center justify-between text-xs">
                <span className="text-[#A1A1AA]">仅看 {selectedDateISO} 的训练</span>
                <button
                  type="button"
                  onClick={() => setSelectedDateISO(null)}
                  className="text-[#C8FF00] font-medium"
                >
                  查看整月
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Log List */}
      {visibleLogs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#27272F] py-10 text-center text-xs text-[#71717A]">
          {selectedDateISO
            ? `${selectedDateISO} 无训练记录`
            : `${calYear}年${calMonth + 1}月暂无训练记录`}
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleLogs.map((s) => {
            const isOpen = expandedSessionId === s.id;
            return (
              <div
                key={s.id}
                className="rounded-2xl bg-[#141418] border border-[#22222A] p-4 space-y-2.5"
              >
                <button
                  type="button"
                  onClick={() => setExpandedSessionId(isOpen ? null : s.id)}
                  className="w-full text-left flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#F4F4F5] truncate">
                      {s.routineName}
                    </div>
                    <div className="text-xs font-mono text-[#71717A] mt-0.5">
                      {formatDateISO(s.startedAt)} · {formatDurationHM(s.durationSec)}
                    </div>
                  </div>
                  <span className="text-xs text-[#71717A] shrink-0">
                    {isOpen ? '收起 ▲' : '详情 ▼'}
                  </span>
                </button>

                <div className="space-y-1 text-xs font-mono text-[#A1A1AA]">
                  {(isOpen ? s.entries : s.entries.slice(0, 4)).map((entry) => (
                    <div key={entry.id} className="leading-relaxed">
                      <span className="text-[#E4E4E7]">• {entry.exerciseName}</span>：
                      {summarizeEntryPerformance(entry)}
                      {entry.note && (
                        <span className="text-[#71717A]">（{entry.note}）</span>
                      )}
                    </div>
                  ))}
                  {!isOpen && s.entries.length > 4 && (
                    <div className="text-[#71717A]">… 还有 {s.entries.length - 4} 项</div>
                  )}
                </div>

                {s.notes && (
                  <div className="text-xs text-[#A1A1AA] pt-2 border-t border-[#1E1E24]">
                    总备注：{s.notes}
                  </div>
                )}

                {isOpen && (
                  <div className="pt-2 border-t border-[#1E1E24] flex justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        if (window.confirm('确认删除这条历史训练记录？')) {
                          await db.sessions.delete(s.id);
                        }
                      }}
                      className="text-xs text-[#FF453A] inline-flex items-center gap-1 py-1 px-2 rounded-lg hover:bg-[#FF453A]/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> 删除记录
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* EXPORT MARKDOWN REPORT MODAL */}
      {exportOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-5 space-y-3.5 max-h-[90vh] flex flex-col animate-slide-up safe-bottom">
            <div className="flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold">导出 AI 复盘报告</h3>
                <p className="text-xs text-[#71717A] mt-0.5">
                  直接粘贴给外部任意 AI 分析进步与疲劳
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                className="w-8 h-8 rounded-full bg-[#1E1E26] flex items-center justify-center text-[#A1A1AA]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {([14, 30, 90, 'all'] as const).map((r) => (
                <button
                  key={String(r)}
                  type="button"
                  onClick={() => setExportRange(r)}
                  className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition ${
                    exportRange === r
                      ? 'bg-[#C8FF00] text-[#09090B] border-transparent'
                      : 'bg-[#0E0E12] text-[#A1A1AA] border-[#22222A]'
                  }`}
                >
                  {r === 'all' ? '全部' : `${r} 天`}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-xs text-[#A1A1AA] shrink-0 cursor-pointer">
              <input
                type="checkbox"
                checked={includePrompt}
                onChange={(e) => setIncludePrompt(e.target.checked)}
                className="accent-[#C8FF00]"
              />
              附带一句复盘引导提示词
            </label>

            <pre className="flex-1 min-h-[200px] max-h-[45vh] overflow-y-auto p-3 rounded-xl bg-[#09090B] border border-[#22222A] text-xs font-mono text-[#D4D4D8] whitespace-pre-wrap leading-relaxed">
              {reportMarkdown}
            </pre>

            <div className="grid grid-cols-2 gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleCopyReport}
                className="py-3 rounded-xl bg-[#C8FF00] text-[#09090B] text-xs font-bold inline-flex items-center justify-center gap-1.5 active:scale-95 transition"
              >
                <Copy className="w-3.5 h-3.5" />
                {copied ? '已复制！' : '一键复制 Markdown'}
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `grit-report-${formatDateISO(Date.now())}.md`,
                    reportMarkdown,
                    'text/markdown;charset=utf-8'
                  )
                }
                className="py-3 rounded-xl bg-[#22222A] text-[#F4F4F5] text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition"
              >
                <Download className="w-3.5 h-3.5" /> 下载 .md
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
