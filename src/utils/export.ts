import { db, extractNumericLoad } from '../db/database';
import type { SessionEntry, WorkoutSession } from '../types';
import { MODE_LABELS } from '../types';

export function formatDateISO(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDurationHM(sec: number): string {
  if (sec < 60) return Math.floor(sec) + ' 秒';
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins} 分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h} 小时 ${m} 分钟`;
}

export function formatMS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function formatHMS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return (h > 0 ? `${String(h).padStart(2, '0')}:` : '') + `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function calculatePace(durationMinStr: string, distanceKmStr: string): string {
  const mins = parseFloat(durationMinStr);
  const km = parseFloat(distanceKmStr);
  if (!mins || !km || km <= 0) return '';
  const paceMin = mins / km;
  const pm = Math.floor(paceMin);
  const ps = Math.round((paceMin - pm) * 60);
  if (ps === 60) return `${pm + 1}'00"/km`;
  return `${pm}'${String(ps).padStart(2, '0')}"/km`;
}

export function formatLoadDisplay(raw?: string): string {
  if (!raw) return '';
  const s = raw.trim();
  if (!s) return '';
  // Pure number or signed number (e.g. "15", "+15", "-10", "12.5") -> append "kg"
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) {
    return `${s}kg`;
  }
  // Multiplier like "2x16" or "2×16" -> normalize to "2×16kg"
  const mult = s.match(/^(\d+(?:\.\d+)?)\s*[xX×*]\s*(\d+(?:\.\d+)?)$/);
  if (mult) {
    return `${mult[1]}×${mult[2]}kg`;
  }
  return s;
}

export function summarizeEntryPerformance(entry: SessionEntry): string {
  if (entry.sets?.some(s => s.done) && entry.sets.some(s => !s.done)) {
    return entry.sets.map((s,i) => s.done ? '第 ' + (i+1) + ' 组 ' +
      [entry.trackLoad && formatLoadDisplay(s.load), s.value + (entry.mode === 'hold' ? ' 秒' : ' 次')].filter(Boolean).join(' × ') : ''
    ).filter(Boolean).join(' / ');
  }
  if (entry.mode === 'reps' && entry.sets) {
    const done = entry.sets.filter((s) => s.done);
    if (!done.length) return '未完成（跳过）';
    const allSameLoad = done.every((s) => (s.load || '') === (done[0].load || ''));
    const firstLoad = formatLoadDisplay(done[0].load);
    if (allSameLoad && entry.trackLoad && firstLoad) {
      return `${firstLoad} × ${done.map((s) => s.value || '0').join(', ')}`;
    }
    return done
      .map((s) => {
        const ld = formatLoadDisplay(s.load);
        return entry.trackLoad && ld ? `${ld}×${s.value || '0'}` : `${s.value || '0'}次`;
      })
      .join(' / ');
  }
  if (entry.mode === 'hold' && entry.sets) {
    const done = entry.sets.filter((s) => s.done);
    if (!done.length) return '未完成（跳过）';
    const allSameLoad = done.every((s) => (s.load || '') === (done[0].load || ''));
    const firstLoad = formatLoadDisplay(done[0].load);
    if (allSameLoad && entry.trackLoad && firstLoad) {
      return `${firstLoad} · ${done.map((s) => `${s.value || '0'}s`).join(', ')}`;
    }
    return done
      .map((s) => {
        const ld = formatLoadDisplay(s.load);
        return entry.trackLoad && ld ? `${ld} ${s.value || '0'}s` : `${s.value || '0'}s`;
      })
      .join(', ');
  }
  if (entry.mode === 'complex' && entry.rounds) {
    const done = entry.rounds.filter((r) => r.done);
    if (!done.length) return '未完成（跳过）';
    const recipeText = entry.recipe?.length ? `[${entry.recipe.join(' → ')}] ` : '';
    if (done.length !== entry.rounds.length || done.some(r => r.load !== done[0].load)) {
      return recipeText + entry.rounds.map((r,i) => r.done ? [
        '第 ' + (i+1) + ' 轮', entry.trackLoad && formatLoadDisplay(r.load), r.summary
      ].filter(Boolean).join(' · ') : '').filter(Boolean).join(' | ');
    }
    const ld = formatLoadDisplay(done[0].load);
    const load = entry.trackLoad && ld ? `${ld} · ` : '';
    return `${recipeText}${load}${done.length} 轮（${done.map((r) => r.summary).join(' | ')}）`;
  }
  if (entry.mode === 'time_block' && entry.timeBlock) {
    const b = entry.timeBlock;
    if (!b.done) return '未完成（跳过）';
    const parts: string[] = b.elapsedSec ? [`时长 ${formatMS(b.elapsedSec)}`] : [];
    if (b.rounds > 0) parts.push(`${b.rounds} 轮/次`);
    if (b.best.trim()) parts.push(`最佳 ${b.best.trim()}`);
    if (b.note.trim()) parts.push(`备注：${b.note.trim()}`);
    return parts.join(' · ');
  }
  if (entry.mode === 'cardio' && entry.cardio) {
    const c = entry.cardio;
    if (!c.done) return '未完成（跳过）';
    const parts: string[] = [];
    if (c.durationSec != null) parts.push(c.durationSec < 60 ? c.durationSec + ' 秒' : formatHMS(c.durationSec));
    else if (c.durationMin) parts.push(`${c.durationMin} 分钟`);
    if (c.distanceKm) {
      const pace = calculatePace(c.durationMin, c.distanceKm);
      parts.push(`${c.distanceKm} km${pace ? ` (${pace})` : ''}`);
    }
    if (c.param.trim()) parts.push(c.param.trim());
    if (c.note.trim()) parts.push(`备注：${c.note.trim()}`);
    return parts.join(' · ') || '已完成';
  }
  return '';
}

export function getEntryBestMetric(entry: SessionEntry): { score: number; label: string } | null {
  if (entry.mode === 'reps' && entry.sets) {
    const done = entry.sets.filter((s) => s.done);
    if (!done.length) return null;
    let bestScore = -Infinity;
    let bestLabel = '';
    for (const s of done) {
      const reps = parseFloat(s.value) || 0;
      const load = entry.trackLoad ? extractNumericLoad(s.load) : null;
      const score = load !== null ? load * 1000 + reps : reps;
      if (score > bestScore) {
        bestScore = score;
        const ld = formatLoadDisplay(s.load);
        bestLabel = entry.trackLoad && ld ? `${ld} × ${reps}` : `${reps} 次`;
      }
    }
    return { score: bestScore, label: bestLabel };
  }
  if (entry.mode === 'hold' && entry.sets) {
    const done = entry.sets.filter((s) => s.done);
    if (!done.length) return null;
    let bestSec = 0;
    let bestLabel = '';
    for (const s of done) {
      const sec = parseFloat(s.value) || 0;
      if (sec >= bestSec) {
        bestSec = sec;
        const ld = formatLoadDisplay(s.load);
        bestLabel = entry.trackLoad && ld ? `${ld} · ${sec}s` : `${sec}s`;
      }
    }
    return { score: bestSec, label: bestLabel };
  }
  if (entry.mode === 'time_block' && entry.timeBlock?.done) {
    const b = entry.timeBlock;
    const bestNum = extractNumericLoad(b.best) ?? (b.rounds || b.elapsedSec);
    const label = b.best.trim()
      ? `最佳 ${b.best.trim()}`
      : b.rounds > 0
      ? `${b.rounds} 轮`
      : formatMS(b.elapsedSec);
    return { score: bestNum, label };
  }
  if (entry.mode === 'complex' && entry.rounds) {
    const done = entry.rounds.filter((r) => r.done);
    if (!done.length) return null;
    const ld = formatLoadDisplay(done[0].load);
    const load = entry.trackLoad && ld ? `${ld} · ` : '';
    return { score: done.length, label: `${load}${done.length} 轮` };
  }
  if (entry.mode === 'cardio' && entry.cardio?.done) {
    const c = entry.cardio;
    const km = parseFloat(c.distanceKm) || 0;
    const mins = parseFloat(c.durationMin) || 0;
    const label = summarizeEntryPerformance(entry);
    return { score: km > 0 ? km : mins, label };
  }
  return null;
}

export function generateMarkdownReport(
  sessions: WorkoutSession[],
  rangeDays: number | 'all',
  includePromptHeader = true
): string {
  const now = Date.now();
  const filtered = sessions
    .filter(s => s.entries.some(e => e.sets?.some(r => r.done) || e.rounds?.some(r => r.done) || e.cardio?.done || e.timeBlock?.done))
    .filter((s) => (rangeDays === 'all' ? true : now - s.startedAt <= rangeDays * 86400 * 1000))
    .sort((a, b) => b.startedAt - a.startedAt);

  if (!filtered.length) {
    return '# 训练复盘报告\n\n当前所选时间范围内暂无已保存的训练记录。';
  }

  const oldest = filtered[filtered.length - 1];
  const newest = filtered[0];
  const totalSec = filtered.reduce((acc, s) => acc + (s.durationSec || 0), 0);
  const coverage = (now - oldest.startedAt) / 86400000;
  const spanDays = rangeDays === 'all' ? Math.floor(coverage) + 1 : rangeDays;
  const perWeek = ((filtered.length / spanDays) * 7).toFixed(1);

  // Aggregate per-exercise progress
  const exMap = new Map<
    string,
    { name: string; count: number; first: string; latest: string; bestScore: number; bestLabel: string }
  >();

  // Traverse chronologically (oldest -> newest)
  for (const s of [...filtered].reverse()) {
    for (const entry of s.entries) {
      const best = getEntryBestMetric(entry);
      if (!best) continue;
      const summary = summarizeEntryPerformance(entry);
      const curr = exMap.get(entry.exerciseId);
      if (!curr) {
        exMap.set(entry.exerciseId, {
          name: entry.exerciseName,
          count: 1,
          first: summary,
          latest: summary,
          bestScore: best.score,
          bestLabel: best.label
        });
      } else {
        curr.count += 1;
        curr.latest = summary;
        if (best.score >= curr.bestScore) {
          curr.bestScore = best.score;
          curr.bestLabel = best.label;
        }
      }
    }
  }

  const lines: string[] = [];
  if (includePromptHeader) {
    lines.push(
      '> 以下是我近期真实训练日志（含徒手神技、力量与有氧）。请帮我客观复盘进步趋势、瓶颈、疲劳/关节风险信号，并给出下一阶段具体微调建议。'
    );
    lines.push('');
  }

  const rangeTitle = rangeDays === 'all' ? '全部历史' : `近 ${rangeDays} 天`;
  lines.push(`# GRIT 训练复盘报告（${rangeTitle} · ${formatDateISO(oldest.startedAt)} 至 ${formatDateISO(newest.startedAt)}）`);
  lines.push('');
  lines.push('## 一、周期概览');
  lines.push(`- 训练次数：**${filtered.length} 次**` +
    (coverage >= 7 ? `（按 ${spanDays} 天计算，平均 **${perWeek} 次/周**）` : ''));
  lines.push(`- 累计训练时长：**${formatDurationHM(totalSec)}**`);
  lines.push('');

  if (exMap.size > 0) {
    lines.push('## 二、动作进展速览');
    lines.push('| 动作 | 练过次数 | 期初表现 | 最近表现 | 周期最佳 |');
    lines.push('| :--- | :---: | :--- | :--- | :--- |');
    const sortedEx = [...exMap.values()].sort((a, b) => b.count - a.count);
    for (const row of sortedEx) {
      lines.push(`| ${row.name} | ${row.count} | ${row.first} | ${row.latest} | ${row.bestLabel} |`);
    }
    lines.push('');
  }

  lines.push('## 三、完整训练流水');
  for (const s of filtered) {
    lines.push(`### ${formatDateISO(s.startedAt)} · ${s.routineName}（${formatDurationHM(s.durationSec)}）`);
    for (const entry of s.entries) {
      const perf = summarizeEntryPerformance(entry);
      const modeTag = entry.mode !== 'reps' ? ` [${MODE_LABELS[entry.mode]}]` : '';
      const notePart = entry.note?.trim() ? `（备注：${entry.note.trim()}）` : '';
      lines.push(`- **${entry.exerciseName}**${modeTag}：${perf}${notePart}`);
    }
    if (s.notes?.trim()) {
      lines.push(`> 总备注：${s.notes.trim()}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export async function exportBackupJSON(): Promise<string> {
  const [exercises, routines, sessions, settings] = await Promise.all([
    db.exercises.toArray(),
    db.routines.toArray(),
    db.sessions.toArray(),
    db.settings.toArray()
  ]);
  return JSON.stringify(
    {
      app: 'GRIT',
      version: 1,
      exportedAt: new Date().toISOString(),
      exercises,
      routines,
      sessions,
      settings
    },
    null,
    2
  );
}

export async function importBackupJSON(raw: string): Promise<{ exercises: number; routines: number; sessions: number }> {
  const parsed = JSON.parse(raw);
  if (!parsed || !Array.isArray(parsed.exercises) || !Array.isArray(parsed.routines) || !Array.isArray(parsed.sessions)) {
    throw new Error('备份文件格式不正确');
  }
  await db.transaction('rw', db.exercises, db.routines, db.sessions, db.settings, async () => {
    await db.exercises.clear();
    await db.routines.clear();
    await db.sessions.clear();
    if (parsed.exercises.length) await db.exercises.bulkPut(parsed.exercises);
    if (parsed.routines.length) await db.routines.bulkPut(parsed.routines);
    if (parsed.sessions.length) await db.sessions.bulkPut(parsed.sessions);
    if (Array.isArray(parsed.settings) && parsed.settings.length) {
      await db.settings.bulkPut(parsed.settings);
    }
  });
  return {
    exercises: parsed.exercises.length,
    routines: parsed.routines.length,
    sessions: parsed.sessions.length
  };
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
