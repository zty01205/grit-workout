import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X
} from 'lucide-react';
import { db, extractNumericLoad } from '../db/database';
import { loadPersonalSchedulePreset } from '../db/presets';
import { playCompleteBeep, primeAudio } from '../utils/audio';
import type { AppSettings, Exercise, SessionEntry, WorkoutSession } from '../types';
import { MODE_LABELS } from '../types';
import {
  downloadTextFile,
  exportBackupJSON,
  formatDateISO,
  getEntryBestMetric,
  importBackupJSON,
  summarizeEntryPerformance
} from '../utils/export';
import { ExerciseModal } from './ExerciseModal';
import { useBackHandler } from '../utils/backStack';
import { selectAllOnFocus } from '../utils/input';

// PR ranking scores include tie-breakers. Plot a physical quantity instead.
function trendPoint(e: SessionEntry) {
  const sets = e.sets?.filter(s => s.done) ?? [];
  if (e.mode === 'reps' && e.trackLoad) {
    const loads = sets.map(s => extractNumericLoad(s.load)).filter((n): n is number => n !== null);
    if (loads.length) return { metric: '最大负重 · kg', score: Math.max(...loads) };
  }
  if (sets.length) return {
    metric: e.mode === 'hold' ? '最长支撑 · 秒' : '单组最多 · 次',
    score: Math.max(...sets.map(s => Number(s.value) || 0))
  };
  if (e.rounds) return { metric: '完成轮数 · 轮', score: e.rounds.filter(r => r.done).length };
  if (e.cardio && Number(e.cardio.distanceKm) > 0) return { metric: '距离 · km', score: Number(e.cardio.distanceKm) };
  return {
    metric: '训练时长 · 秒',
    score: e.timeBlock?.elapsedSec ?? e.cardio?.durationSec ?? Math.round(Number(e.cardio?.durationMin || 0) * 60)
  };
}

interface LibraryTabProps {
  exercises: Exercise[];
  sessions: WorkoutSession[];
  settings: AppSettings;
}

export const LibraryTab: React.FC<LibraryTabProps> = ({
  exercises,
  sessions,
  settings
}) => {
  const [query, setQuery] = useState('');
  const [selectedExId, setSelectedExId] = useState<string | null>(null);
  const [editingEx, setEditingEx] = useState<Exercise | null | 'new' | 'complex'>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prepInputStr, setPrepInputStr] = useState<string>(String(settings.prepCountdownSec));
  const [pasteRestoreOpen, setPasteRestoreOpen] = useState(false);
  const [pasteJsonText, setPasteJsonText] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Build per-exercise stats from sessions (PR, count, chronological records)
  const statsMap = useMemo(() => {
    const sorted = [...sessions].sort((a, b) => b.startedAt - a.startedAt);
    const map = new Map<
      string,
      {
        count: number;
        prScore: number;
        prLabel: string;
        lastTrainedAt: number;
        records: { date: string; startedAt: number; summary: string; metric: string; score: number; note?: string }[];
      }
    >();

    for (const s of sorted) {
      for (const entry of s.entries) {
        const best = getEntryBestMetric(entry);
        if (!best) continue;
        const summary = summarizeEntryPerformance(entry);
        let st = map.get(entry.exerciseId);
        if (!st) {
          st = {
            count: 0,
            prScore: -Infinity,
            prLabel: '暂无记录',
            lastTrainedAt: 0,
            records: []
          };
          map.set(entry.exerciseId, st);
        }
        st.count += 1;
        if (s.startedAt > st.lastTrainedAt) st.lastTrainedAt = s.startedAt;
        if (best.score >= st.prScore) {
          st.prScore = best.score;
          st.prLabel = best.label;
        }
        st.records.push({
          date: formatDateISO(s.startedAt).slice(5),
          startedAt: s.startedAt,
          summary,
          ...trendPoint(entry),
          note: entry.note || entry.timeBlock?.note || entry.cardio?.note
        });
      }
    }
    return map;
  }, [sessions]);

  const filtered = useMemo(
    () =>
      [...exercises]
        .filter((ex) => ex.name.toLowerCase().includes(query.trim().toLowerCase()))
        .sort((a, b) => {
          const la = statsMap.get(a.id)?.lastTrainedAt ?? a.lastUsedAt;
          const lb = statsMap.get(b.id)?.lastTrainedAt ?? b.lastUsedAt;
          return lb - la;
        }),
    [exercises, query, statsMap]
  );

  const selectedExercise = selectedExId
    ? exercises.find((e) => e.id === selectedExId) ?? null
    : null;
  const selectedStat = selectedExId ? statsMap.get(selectedExId) ?? null : null;

  useBackHandler(!!selectedExercise, () => setSelectedExId(null), 10);
  useBackHandler(settingsOpen, () => setSettingsOpen(false), 25);

  const updateSettings = async (patch: Partial<AppSettings>) => {
    await db.settings.put({ ...settings, ...patch, id: 'default' });
  };

  const handleExportJSON = async () => {
    const json = await exportBackupJSON();
    try {
      await navigator.clipboard.writeText(json);
    } catch {
      // Clipboard optional; still trigger download
    }
    downloadTextFile(
      `grit-backup-${formatDateISO(Date.now())}.json`,
      json,
      'application/json;charset=utf-8'
    );
    setStatusMsg('备份已导出并复制');
  };

  const handlePasteRestore = async () => {
    if (!pasteJsonText.trim()) return;
    try {
      if (!window.confirm('恢复备份会覆盖当前本地所有数据，确认继续？')) return;
      const res = await importBackupJSON(pasteJsonText);
      setStatusMsg(
        `恢复成功：${res.routines} 个训练日，${res.exercises} 个动作，${res.sessions} 条历史`
      );
      setPasteJsonText('');
      setPasteRestoreOpen(false);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'JSON 格式不正确');
    }
  };

  const handleImportJSON = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (!window.confirm('导入备份会覆盖当前本地所有数据，确认继续？')) return;
      const res = await importBackupJSON(text);
      setStatusMsg(
        `恢复成功：${res.routines} 个训练日，${res.exercises} 个动作，${res.sessions} 条历史`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '导入失败');
    } finally {
      e.target.value = '';
    }
  };

  const renderTrendChart = (records: { date: string; score: number }[]) => {
    const pts = [...records].reverse().slice(-12);
    if (pts.length < 2) {
      return (
        <div className="py-6 text-center text-xs text-[#9595A3]">
          暂无趋势数据
        </div>
      );
    }
    const vals = pts.map((p) => p.score);
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const span = rawMax - rawMin || 1;
    const min = rawMin - span * 0.15;
    const max = rawMax + span * 0.15;
    const w = 320;
    const h = 104;
    const padX = 18;
    const padY = 18;

    const coords = pts.map((p, i) => ({
      x: padX + (i / (pts.length - 1)) * (w - padX * 2),
      y: h - padY - ((p.score - min) / (max - min || 1)) * (h - padY * 2),
      value: p.score,
      date: p.date
    }));

    const linePts = coords.map((c) => `${c.x},${c.y}`).join(' ');
    return (
      <svg viewBox={`0 0 ${w} ${h + 18}`} className="w-full overflow-visible">
        <line
          x1={padX}
          y1={h - padY}
          x2={w - padX}
          y2={h - padY}
          stroke="#27272F"
          strokeDasharray="3 3"
        />
        <polyline
          fill="none"
          stroke="#C8FF00"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={linePts}
        />
        {coords.map((c, idx) => (
          <g key={idx}>
            <circle cx={c.x} cy={c.y} r="4" fill="#09090B" stroke="#C8FF00" strokeWidth="2.4" />
            {(idx === 0 || idx === coords.length - 1 || coords.length <= 5) && (
              <text x={c.x} y={c.y - 9} textAnchor="middle" fontSize="11" fill="#E4E4E7">{c.value}</text>
            )}
            {(idx === 0 || idx === coords.length - 1 || coords.length <= 5) && (
              <text
                x={c.x}
                y={h + 12}
                textAnchor="middle"
                fill="#9595A3"
                fontSize="10"
                fontFamily="ui-monospace, monospace"
              >
                {c.date}
              </text>
            )}
          </g>
        ))}
      </svg>
    );
  };

  // --- DETAIL VIEW (Stays cleanly inside Library Tab!) ---
  if (selectedExercise) {
    const metric = selectedStat?.records[0]?.metric;
    const points = selectedStat?.records.filter(r => r.metric === metric) ?? [];
    const sameDay = points.length > 1 && points.slice(0,12).every(r => r.date === points[0].date);
    return (
      <div className="px-4 pt-3 pb-28 max-w-lg mx-auto space-y-4 safe-top">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedExId(null)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A1A1AA] hover:text-[#F4F4F5] py-1"
          >
            <ArrowLeft className="w-4 h-4" /> 返回动作库
          </button>

          <button
            type="button"
            onClick={() => setEditingEx(selectedExercise)}
            className="px-3 py-1.5 rounded-xl bg-[#141418] border border-[#27272F] text-xs font-semibold text-[#E4E4E7] inline-flex items-center gap-1"
          >
            <Pencil className="w-3.5 h-3.5" /> 编辑
          </button>
        </div>

        <div>
          <h1 className="text-xl font-bold tracking-tight">{selectedExercise.name}</h1>
          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs font-mono text-[#9595A3]">
            <span className="px-2 py-0.5 rounded-md bg-[#141418] border border-[#22222A] text-[#A1A1AA]">
              {MODE_LABELS[selectedExercise.defaultMode]}
            </span>
            {selectedExercise.defaultRestSec > 0 && (
              <span>默认休 {selectedExercise.defaultRestSec}s</span>
            )}
            {(selectedExercise.defaultMode === 'reps' ||
              selectedExercise.defaultMode === 'hold' ||
              selectedExercise.defaultMode === 'complex') && (
              <span>{selectedExercise.trackLoad ? '记重量' : '自重'}</span>
            )}
          </div>
        </div>

        {/* PR & Count */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl bg-[#141418] border border-[#22222A] p-3.5">
            <div className="text-xs text-[#9595A3]">历史最佳</div>
            <div className="font-mono text-lg font-bold text-[#C8FF00] mt-1">
              {selectedStat?.prLabel ?? '暂无记录'}
            </div>
          </div>
          <div className="rounded-2xl bg-[#141418] border border-[#22222A] p-3.5">
            <div className="text-xs text-[#9595A3]">累计完成</div>
            <div className="font-mono text-lg font-bold mt-1">
              {selectedStat?.count ?? 0} 次
            </div>
          </div>
        </div>

        {/* Trend Chart */}
        <div className="rounded-2xl bg-[#141418] border border-[#22222A] p-4">
          <div className="text-xs text-[#A1A1AA] mb-2">表现趋势　{metric}</div>
          {renderTrendChart(points.map(r => ({
            ...r, date: sameDay ? new Date(r.startedAt).toTimeString().slice(0,5) : r.date
          })))}
        </div>

        {/* Exercise History List */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[#A1A1AA]">历史记录</div>
          {!selectedStat || selectedStat.records.length === 0 ? (
            <div className="rounded-2xl bg-[#141418] border border-[#22222A] p-6 text-center text-xs text-[#9595A3]">
              该动作尚无已完成记录
            </div>
          ) : (
            selectedStat.records.map((rec, i) => (
              <div
                key={i}
                className="rounded-xl bg-[#141418] border border-[#22222A] p-3 flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-mono font-semibold text-[#F4F4F5]">
                    {rec.summary}
                  </div>
                  {rec.note && <div className="text-xs text-[#9595A3] mt-1">{rec.note}</div>}
                </div>
                <span className="text-xs font-mono text-[#9595A3] shrink-0">{rec.date} {new Date(rec.startedAt).toTimeString().slice(0,5)}</span>
              </div>
            ))
          )}
        </div>

        {/* Delete Exercise */}
        <div className="pt-2">
          <button
            type="button"
            onClick={async () => {
              if (window.confirm(`确认删除「${selectedExercise.name}」？`)) {
                await db.exercises.delete(selectedExercise.id);
                setSelectedExId(null);
              }
            }}
            className="w-full py-3 rounded-xl bg-[#FF453A]/10 text-[#FF453A] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" /> 删除动作
          </button>
        </div>

        {editingEx && (
          <ExerciseModal
            initial={editingEx === 'new' || editingEx === 'complex' ? null : editingEx}
            onSave={async (ex) => {
              await db.exercises.put(ex);
              setEditingEx(null);
            }}
            onClose={() => setEditingEx(null)}
          />
        )}
      </div>
    );
  }

  // --- MAIN LIST VIEW ---
  return (
    <div className="px-4 pt-3 pb-28 max-w-lg mx-auto space-y-4 safe-top">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">动作库</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEditingEx('new')}
            className="px-3.5 py-2 rounded-xl bg-[#C8FF00] text-[#09090B] text-xs font-bold inline-flex items-center gap-1 active:scale-95 transition"
          >
            <Plus className="w-3.5 h-3.5" /> 新建
          </button>
          <button
            type="button"
            onClick={() => {
              setStatusMsg(null);
              setPrepInputStr(String(settings.prepCountdownSec));
              setSettingsOpen(true);
            }}
            className="w-9 h-9 rounded-xl bg-[#141418] border border-[#27272F] flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5]"
            aria-label="设置与备份"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-[#9595A3] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索动作…"
          className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#141418] border border-[#27272F] text-sm text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
        />
      </div>

      <div className="space-y-2">
        {filtered.map((ex) => {
          const st = statsMap.get(ex.id);
          return (
            <button
              key={ex.id}
              type="button"
              onClick={() => setSelectedExId(ex.id)}
              className="w-full text-left rounded-2xl bg-[#141418] border border-[#22222A] hover:border-[#3A3A46] active:scale-[0.99] p-3.5 flex items-center justify-between gap-2 transition"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[#F4F4F5] truncate">{ex.name}</span>
                  <span className="px-1.5 py-0.5 rounded bg-[#1E1E26] text-[11px] font-mono text-[#A1A1AA] shrink-0">
                    {MODE_LABELS[ex.defaultMode]}
                  </span>
                </div>
                <div className="text-xs font-mono text-[#9595A3] mt-1">
                  {st ? (
                    <>
                      最佳 <span className="text-[#C8FF00]">{st.prLabel}</span> · 累计 {st.count} 次
                    </>
                  ) : (
                    <>
                      暂无记录
                      {ex.defaultRestSec > 0 ? ` · 休 ${ex.defaultRestSec}s` : ''}
                    </>
                  )}
                </div>
              </div>

              <ChevronRight className="w-4 h-4 text-[#52525B] shrink-0" />
            </button>
          );
        })}

        {filtered.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#27272F] py-10 text-center space-y-2">
            <div className="text-xs text-[#9595A3]">未找到匹配动作</div>
            {query.trim() && (
              <button
                type="button"
                onClick={() => setEditingEx('new')}
                className="px-4 py-2 rounded-xl bg-[#C8FF00]/12 border border-[#C8FF00]/40 text-[#C8FF00] text-xs font-bold"
              >
                + 新建「{query.trim()}」
              </button>
            )}
          </div>
        )}
      </div>

      {/* Add Complex Shortcut */}
      <button
        type="button"
        onClick={() => setEditingEx('complex')}
        className="w-full py-3 rounded-2xl border border-dashed border-[#2F2F3A] text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5]"
      >
        + 新建复合循环
      </button>

      {/* Exercise Create / Edit Modal */}
      {editingEx && (
        <ExerciseModal
          initial={editingEx === 'new' || editingEx === 'complex' ? null : editingEx}
          initialName={editingEx === 'new' ? query.trim() : ''}
          forceComplex={editingEx === 'complex'}
          onSave={async (ex) => {
            await db.exercises.put(ex);
            setEditingEx(null);
          }}
          onClose={() => setEditingEx(null)}
        />
      )}

      {/* Settings & Backup Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md bg-[#141418] border-t sm:border border-[#2C2C35] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[90vh] overflow-y-auto animate-slide-up safe-bottom">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">设置</h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="w-8 h-8 rounded-full bg-[#1E1E26] flex items-center justify-center text-[#A1A1AA]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#0E0E12] border border-[#22222A] gap-2">
                <div className="text-sm font-medium min-w-0 flex-1">提示音</div>
                <button
                  type="button"
                  onClick={() => {
                    primeAudio();
                    playCompleteBeep(true, settings.vibrateEnabled);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#1A1A21] border border-[#2C2C35] text-xs font-semibold text-[#C8FF00] inline-flex items-center gap-1 active:scale-95 shrink-0"
                >
                  <Volume2 className="w-3.5 h-3.5" /> 试听
                </button>
                <input
                  type="checkbox"
                  checked={settings.soundEnabled}
                  onChange={(e) => updateSettings({ soundEnabled: e.target.checked })}
                  className="w-5 h-5 accent-[#C8FF00] shrink-0"
                />
              </div>

              <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#0E0E12] border border-[#22222A]">
                <div className="text-sm font-medium">保持亮屏</div>
                <input
                  type="checkbox"
                  checked={settings.keepAwake}
                  onChange={(e) => updateSettings({ keepAwake: e.target.checked })}
                  className="w-5 h-5 accent-[#C8FF00]"
                />
              </label>

              <div className="p-3.5 rounded-xl bg-[#0E0E12] border border-[#22222A] space-y-2.5">
                <div className="text-sm font-medium">默认准备倒数</div>
                <div className="flex items-center gap-1.5 font-mono text-xs">
                  {[0, 3, 5, 10].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => {
                        setPrepInputStr(String(sec));
                        updateSettings({ prepCountdownSec: sec });
                      }}
                      className={`flex-1 py-2 rounded-lg font-bold ${
                        settings.prepCountdownSec === sec
                          ? 'bg-[#C8FF00] text-[#09090B]'
                          : 'bg-[#1A1A21] text-[#A1A1AA]'
                      }`}
                    >
                      {sec === 0 ? '关' : `${sec}s`}
                    </button>
                  ))}
                  <input
                    inputMode="numeric"
                    value={prepInputStr}
                    onFocus={selectAllOnFocus}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^\d]/g, '');
                      setPrepInputStr(raw);
                      if (raw !== '') {
                        updateSettings({
                          prepCountdownSec: Math.max(0, Math.min(60, parseInt(raw, 10) || 0))
                        });
                      }
                    }}
                    onBlur={() => {
                      const num = Math.max(0, Math.min(60, parseInt(prepInputStr, 10) || 0));
                      setPrepInputStr(String(num));
                      updateSettings({ prepCountdownSec: num });
                    }}
                    className="w-16 py-2 px-2 rounded-lg bg-[#141418] border border-[#27272F] text-center text-[#F4F4F5] focus:outline-none focus:border-[#C8FF00]"
                    aria-label="自定义准备秒数"
                  />
                </div>
              </div>
            </div>

            {/* Data & Preset Section */}
            <div className="pt-2 border-t border-[#22222A] space-y-2.5">
              <div className="text-xs font-semibold text-[#A1A1AA]">数据备份</div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleExportJSON}
                  className="py-3 rounded-xl bg-[#1E1E26] border border-[#2C2C35] text-xs font-semibold text-[#F4F4F5] inline-flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5 text-[#C8FF00]" /> 导出备份
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="py-3 rounded-xl bg-[#1E1E26] border border-[#2C2C35] text-xs font-semibold text-[#F4F4F5] inline-flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5 text-[#A1A1AA]" /> 导入备份
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportJSON}
                  className="hidden"
                />
              </div>

              <button
                type="button"
                onClick={() => setPasteRestoreOpen((v) => !v)}
                className="w-full py-2.5 rounded-xl bg-[#0E0E12] border border-[#22222A] text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5]"
              >
                {pasteRestoreOpen ? '收起粘贴恢复' : '粘贴 JSON 恢复'}
              </button>

              {pasteRestoreOpen && (
                <div className="space-y-2">
                  <textarea
                    rows={4}
                    value={pasteJsonText}
                    onChange={(e) => setPasteJsonText(e.target.value)}
                    placeholder="粘贴 JSON 备份…"
                    className="w-full p-3 rounded-xl bg-[#09090B] border border-[#27272F] text-xs font-mono text-[#E4E4E7] focus:outline-none focus:border-[#C8FF00]"
                  />
                  <button
                    type="button"
                    onClick={handlePasteRestore}
                    className="w-full py-2.5 rounded-xl bg-[#C8FF00] text-[#09090B] text-xs font-bold"
                  >
                    确认恢复
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm('重新载入会重置预设训练日的目标和动作设置。确认继续？')) return;
                  await loadPersonalSchedulePreset();
                  setStatusMsg('已载入预设课表');
                }}
                className="w-full py-3 rounded-xl bg-[#C8FF00]/10 border border-[#C8FF00]/35 text-[#C8FF00] text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" /> 载入预设课表
              </button>

              {statusMsg && (
                <div className="px-3 py-2 rounded-xl bg-[#09090B] border border-[#22222A] text-xs text-[#C8FF00] text-center">
                  {statusMsg}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
