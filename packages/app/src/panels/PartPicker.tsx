import {
  type Board,
  BUILTIN_FOOTPRINTS,
  FOOTPRINT_CATEGORIES,
  type Rotation,
} from '@board-sketch/core';
import { Pencil, Plus } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { footprintName } from '../i18n/names';
import { documentStore, useDocumentStore } from '../store/documentStore';
import { uiStore, useUiStore } from '../store/uiStore';

/** Footprints run downwards; on vertical strips they are turned to span the strips again. */
export const defaultRotation = (board: Board): Rotation =>
  board.stripDirection === 'vertical' ? 90 : 0;

export function startPlacing(footprint: string) {
  const { board } = documentStore.getState().history.present;
  uiStore.getState().startPlacing(footprint, defaultRotation(board));
}

/** Part library: a click on a part starts placing it, a second click ends placing. */
export function PartPicker() {
  const { t } = useTranslation();
  const tool = useUiStore((s) => s.tool);
  const active = useUiStore((s) => s.placeFootprint);
  const ui = uiStore.getState();
  const [query, setQuery] = useState('');

  const needle = query.trim().toLocaleLowerCase();
  const matches = (text: string) => text.toLocaleLowerCase().includes(needle);
  const footprints = useDocumentStore((s) => s.history.present.footprints) ?? [];
  const customHeading = t('footprintEditor.custom');
  const custom = matches(customHeading) ? footprints : footprints.filter((f) => matches(f.name));
  const groups = FOOTPRINT_CATEGORIES.flatMap((category) => {
    const categoryName = t(`footprint.category.${category}`);
    const all = BUILTIN_FOOTPRINTS.filter((f) => f.category === category);
    const parts = matches(categoryName) ? all : all.filter((f) => matches(footprintName(t, f.id)));
    return parts.length > 0 ? [{ category, categoryName, parts }] : [];
  });

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && query !== '') {
      e.stopPropagation();
      setQuery('');
    } else if (e.key === 'Enter') {
      const first = groups[0]?.parts[0] ?? custom[0];
      if (first) {
        startPlacing(first.id);
      }
    }
  };

  return (
    <nav className="panel part-picker" aria-label={t('panel.parts')}>
      <h2>{t('panel.parts')}</h2>
      <input
        type="search"
        className="part-search"
        placeholder={t('panel.search')}
        aria-label={t('panel.search')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {groups.length === 0 && custom.length === 0 && <p className="hint">{t('panel.noMatch')}</p>}
      {groups.map(({ category, categoryName, parts }) => (
        <section key={category}>
          <h3>{categoryName}</h3>
          <ul>
            {parts.map((f) => {
              const placing = tool === 'place' && active === f.id;
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    className={placing ? 'active' : undefined}
                    aria-pressed={placing}
                    onClick={() => (placing ? ui.setTool('select') : startPlacing(f.id))}
                  >
                    {footprintName(t, f.id)}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <section className="custom-footprints">
        <h3>{customHeading}</h3>
        <ul>
          {custom.map((f) => {
            const placing = tool === 'place' && active === f.id;
            return (
              <li key={f.id} className="custom-footprint">
                <button
                  type="button"
                  className={placing ? 'active' : undefined}
                  aria-pressed={placing}
                  onClick={() => (placing ? ui.setTool('select') : startPlacing(f.id))}
                >
                  {f.name}
                </button>
                <button
                  type="button"
                  className="edit"
                  title={t('footprintEditor.editNamed', { name: f.name })}
                  aria-label={t('footprintEditor.editNamed', { name: f.name })}
                  onClick={() => ui.openFootprintEditor(f.id)}
                >
                  <Pencil size={14} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" className="new" onClick={() => ui.openFootprintEditor(null)}>
          <Plus size={14} aria-hidden /> {t('footprintEditor.new')}
        </button>
      </section>
    </nav>
  );
}
