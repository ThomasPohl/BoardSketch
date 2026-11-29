import {
  type Board,
  BUILTIN_FOOTPRINTS,
  type FootprintCategory,
  type Rotation,
} from '@board-sketch/core';
import { useTranslation } from 'react-i18next';
import { footprintName } from '../i18n/names';
import { documentStore } from '../store/documentStore';
import { uiStore, useUiStore } from '../store/uiStore';

const CATEGORIES: readonly FootprintCategory[] = [
  'passive',
  'semiconductor',
  'ic',
  'connector',
  'electromechanical',
  'module',
];

/** Footprints run downwards; on vertical strips they are turned to span the strips again. */
export const defaultRotation = (board: Board): Rotation =>
  board.stripDirection === 'vertical' ? 90 : 0;

export function startPlacing(footprint: string) {
  const { board } = documentStore.getState().history.present;
  uiStore.getState().startPlacing(footprint, defaultRotation(board));
}

/** Part library: clicking a part activates the place tool with it. */
export function PartPicker() {
  const { t } = useTranslation();
  const tool = useUiStore((s) => s.tool);
  const active = useUiStore((s) => s.placeFootprint);

  return (
    <nav className="panel part-picker" aria-label={t('panel.parts')}>
      <h2>{t('panel.parts')}</h2>
      {CATEGORIES.map((category) => (
        <section key={category}>
          <h3>{t(`footprint.category.${category}`)}</h3>
          <ul>
            {BUILTIN_FOOTPRINTS.filter((f) => f.category === category).map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  className={tool === 'place' && active === f.id ? 'active' : undefined}
                  aria-pressed={tool === 'place' && active === f.id}
                  onClick={() => startPlacing(f.id)}
                >
                  {footprintName(t, f.id)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}
