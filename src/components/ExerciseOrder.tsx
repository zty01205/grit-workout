import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownUp, ChevronDown, ChevronUp, GripVertical, X } from 'lucide-react';
import { useBackHandler } from '../utils/backStack';

type Row = { id: string; exerciseName: string };
type Props<T extends Row> = {
  items: T[];
  describe: (item: T) => string;
  onClose: () => void;
  onApply: (items: T[]) => void;
};

export function OrderButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="order-trigger" onClick={onClick} aria-label="调整动作顺序">
    <ArrowDownUp size={15} /> 排序
  </button>;
}

// Keep a draft of IDs only. Live timer updates still belong to the latest entry objects.
export function ExerciseOrder<T extends Row>({ items, describe, onApply, onClose }: Props<T>) {
  const [ids, setIds] = useState(() => items.map(i => i.id));
  const byId = new Map(items.map(i => [i.id, i]));
  const list = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointer: number; from: number; to: number; origin: number; y: number;
    scrollTop: number; pitch: number; frame: number; active: boolean;
  } | null>(null);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useBackHandler(true, onClose, 55);
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', escape);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', escape);
    };
  }, []);
  useEffect(() => () => {
    if (drag.current) cancelAnimationFrame(drag.current.frame);
  }, []);

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= ids.length) return;
    const next = ids.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    setIds(next);
    requestAnimationFrame(() => list.current?.children[to]?.scrollIntoView({block: 'nearest'}));
  };

  // Only the handle captures touch. Translate rows without rebuilding the list on each move.
  function draw() {
    const d = drag.current;
    const el = list.current;
    if (!d || !el || !d.active) return;
    const dy = d.y - d.origin + el.scrollTop - d.scrollTop;
    d.to = Math.max(0, Math.min(ids.length - 1, d.from + Math.round(dy / d.pitch)));
    Array.from(el.children).forEach((row, i) => {
      const offset = i === d.from ? dy
        : i > d.from && i <= d.to ? -d.pitch
        : i < d.from && i >= d.to ? d.pitch : 0;
      (row as HTMLElement).style.transform = 'translate3d(0,' + offset + 'px,0)';
    });
  }

  function tick() {
    const d = drag.current;
    const el = list.current;
    if (!d || !el) return;
    const { top, bottom } = el.getBoundingClientRect();
    const edge = Math.min(52, (bottom - top) / 4);
    const speed = Math.max(0, d.y - bottom + edge) - Math.max(0, top + edge - d.y);
    if (speed) el.scrollTop += Math.max(-12, Math.min(12, speed * 0.23));
    draw();
    d.frame = requestAnimationFrame(tick);
  }

  function start(event: React.PointerEvent<HTMLButtonElement>, index: number) {
    const el = list.current;
    if (!el || !event.isPrimary || event.button !== 0 || drag.current || el.children.length < 2) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const pitch = el.children[1].getBoundingClientRect().top - el.children[0].getBoundingClientRect().top;
    drag.current = { pointer: event.pointerId, from: index, to: index, origin: event.clientY,
      y: event.clientY, scrollTop: el.scrollTop, pitch, frame: 0, active: false };
  }

  function track(event: React.PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    d.y = event.clientY;
    if (!d.active && Math.abs(d.y - d.origin) >= 7) {
      d.active = true;
      list.current?.children[d.from].classList.add('lifting');
      d.frame = requestAnimationFrame(tick);
    }
  }

  function finish(event: React.PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    const el = list.current;
    if (!el || !d || d.pointer !== event.pointerId) return;
    cancelAnimationFrame(d.frame);
    if (event.type === 'pointerup' && d.active) {
      d.y = event.clientY;
      draw();
      move(d.from, d.to);
    }
    drag.current = null;
    for (const row of Array.from(el.children)) {
      row.classList.remove('lifting');
      (row as HTMLElement).style.transform = '';
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm"
      onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label="动作排序" className="order-sheet safe-bottom animate-slide-up"
        onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center">
          <h2 className="font-bold text-lg">动作排序</h2>
          <button type="button" onClick={onClose} aria-label="取消排序" className="p-2 text-[#b1b1bd]"><X size={18} /></button>
        </div>
        <p className="text-[13px] text-[#acacb7] mb-3">拖动左侧手柄，或点箭头微调顺序</p>
        <div className="order-list" ref={list}>
          {ids.map((id, i) => {
            const item = byId.get(id)!;
            return <div key={id} className="order-row">
              <button type="button" aria-label={'拖动' + item.exerciseName} className="order-grip"
                onPointerDown={e => start(e, i)} onPointerMove={track} onPointerUp={finish}
                onLostPointerCapture={finish} onPointerCancel={finish}>
                <GripVertical size={20}/>
              </button>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold truncate">{item.exerciseName}</div>
                <div className="text-xs text-[#a5a5b2] mt-0.5">{describe(item)}</div>
              </div>
              <button type="button" aria-label={'上移' + item.exerciseName} onClick={() => move(i,i-1)} disabled={!i}><ChevronUp size={19}/></button>
              <button type="button" aria-label={'下移' + item.exerciseName} onClick={() => move(i,i+1)} disabled={i === ids.length-1}><ChevronDown size={19}/></button>
            </div>;
          })}
        </div>
        <button type="button" className="quick-start mt-4 shrink-0" onClick={() => onApply(ids.map(id => byId.get(id)!))}>完成排序</button>
      </section>
    </div>
  );
}
