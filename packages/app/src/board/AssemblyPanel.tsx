import {
  type AssemblyStep,
  assemblySteps,
  type BoardDocument,
  colorCodeOf,
  libraryOf,
  resistorAxial,
  stepKey,
} from '@board-sketch/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readProgress, writeProgress } from '../file/assemblyProgress';
import { useFileStore } from '../file/fileStore';
import { footprintName } from '../i18n/names';
import { documentStore, useDocument } from '../store/documentStore';
import { uiStore } from '../store/uiStore';

/** `localStorage`, or null where it is not available. */
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Selects the item of a step, so the board highlights it and dims the rest, and
 * shows the side of the board the step is done on.
 */
function focusStep(step: AssemblyStep | undefined) {
  if (step) {
    uiStore.getState().setView(step.side);
  }
  documentStore.getState().select({
    components: step?.kind === 'component' ? [step.id] : [],
    wires: step?.kind === 'wire' || step?.kind === 'blob' ? [step.id] : [],
    cuts: step?.kind === 'cut' ? [step.id] : [],
  });
}

type T = ReturnType<typeof useTranslation>['t'];

/** Instruction text of a step. */
function instruction(
  step: AssemblyStep,
  doc: BoardDocument,
  t: T,
): { title: string; detail: string } {
  const [first = '', second = ''] = step.holes;
  switch (step.kind) {
    case 'flip':
      return step.side === 'top'
        ? { title: t('assembly.flipToTop'), detail: t('assembly.flipToTopHint') }
        : { title: t('assembly.flipToBottom'), detail: t('assembly.flipToBottomHint') };
    case 'cut':
      return step.holes.length === 1
        ? { title: t('assembly.drill', { hole: first }), detail: t('assembly.cutHint') }
        : { title: t('assembly.cut', { a: first, b: second }), detail: t('assembly.cutHint') };
    case 'wire': {
      const side = doc.wires.find((w) => w.id === step.id)?.side;
      return side === 'bottom'
        ? { title: t('assembly.bridge', { a: first, b: second }), detail: t('assembly.bridgeHint') }
        : { title: t('assembly.wire', { a: first, b: second }), detail: '' };
    }
    case 'blob':
      return { title: t('assembly.blob', { a: first, b: second }), detail: t('assembly.blobHint') };
    case 'component': {
      const c = doc.components.find((x) => x.id === step.id);
      if (!c) {
        return { title: '', detail: '' };
      }
      const name = [c.designator, c.value].filter(Boolean).join(' ');
      let detail = t('assembly.pins', { holes: step.holes.join(', ') });
      if (c.footprint === resistorAxial.id) {
        const code = colorCodeOf(c.value, Number(c.params.bands) === 5 ? 5 : 4);
        if (code) {
          const colors = [...code.value, ...(code.value.length > 1 ? [code.tolerance] : [])];
          const bands = colors.map((color) => t(`resistor.color.${color}`)).join(' – ');
          detail += ` · ${t('resistor.code')}: ${bands}`;
        }
      }
      return { title: `${name} · ${footprintName(t, c.footprint, libraryOf(doc))}`, detail };
    }
  }
}

/**
 * Guided build: one step at a time, highlighted on the board. Space ticks the
 * current step off and moves on; arrow keys go back and forth. Progress is
 * kept in the browser per document.
 */
export function AssemblyPanel() {
  const { t } = useTranslation();
  const doc = useDocument();
  const created = useFileStore((s) => s.created);
  const steps = useMemo(() => assemblySteps(doc), [doc]);
  const [done, setDone] = useState<Set<string>>(() => {
    const s = storage();
    return s ? readProgress(s, created) : new Set();
  });
  const [index, setIndex] = useState(() => {
    const first = steps.findIndex((s) => !done.has(stepKey(s)));
    return Math.max(first, 0);
  });
  const current = steps[Math.min(index, steps.length - 1)];

  useEffect(() => {
    focusStep(current);
  }, [current]);

  // Each step turns the view to its side; leaving the assembly view restores the side shown before.
  const [viewBefore] = useState(() => uiStore.getState().view);
  useEffect(() => () => uiStore.getState().setView(viewBefore), [viewBefore]);

  const toggle = (step: AssemblyStep | undefined, advance: boolean) => {
    if (!step) {
      return;
    }
    const next = new Set(done);
    const key = stepKey(step);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
      if (advance) {
        setIndex((i) => Math.min(i + 1, steps.length - 1));
      }
    }
    setDone(next);
    const s = storage();
    if (s) {
      writeProgress(s, created, next);
    }
  };
  const go = (delta: number) => setIndex((i) => Math.max(0, Math.min(steps.length - 1, i + delta)));

  // Keys of the assembly mode take precedence over the board shortcuts (arrows move parts there).
  const latest = useRef({ toggle, go, current });
  latest.current = { toggle, go, current };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) {
        return;
      }
      const { toggle: tick, go: move, current: step } = latest.current;
      switch (e.key) {
        case ' ':
          tick(step, true);
          break;
        case 'ArrowRight':
        case 'ArrowDown':
          move(1);
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
          move(-1);
          break;
        case 'Escape':
          uiStore.getState().setAssembly(false);
          break;
        default:
          return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, []);

  if (!current) {
    return (
      <section className="assembly-panel" aria-label={t('assembly.title')}>
        <p>{t('assembly.empty')}</p>
      </section>
    );
  }
  const { title, detail } = instruction(current, doc, t);
  const count = steps.filter((s) => done.has(stepKey(s))).length;
  const isDone = done.has(stepKey(current));

  return (
    <section className="assembly-panel" aria-label={t('assembly.title')}>
      <p className="assembly-progress">
        {t('assembly.progress', { step: index + 1, steps: steps.length, done: count })}
      </p>
      <p className={`assembly-step${isDone ? ' done' : ''}`}>{title}</p>
      {detail && <p className="assembly-detail">{detail}</p>}
      <div className="assembly-actions">
        <button type="button" onClick={() => go(-1)} disabled={index === 0}>
          {t('assembly.previous')}
        </button>
        <button type="button" className="primary" onClick={() => toggle(current, true)}>
          {isDone ? t('assembly.undone') : t('assembly.done')}
        </button>
        <button type="button" onClick={() => go(1)} disabled={index >= steps.length - 1}>
          {t('assembly.next')}
        </button>
        <button type="button" onClick={() => uiStore.getState().setAssembly(false)}>
          {t('assembly.exit')}
        </button>
      </div>
      <p className="hint">{t('assembly.keys')}</p>
    </section>
  );
}
