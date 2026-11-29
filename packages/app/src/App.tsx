import {
  type Board,
  type GridPos,
  holeLabel,
  type Side,
  type StripDirection,
} from '@board-sketch/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BoardView } from './board/BoardView';
import { LANGUAGES } from './i18n';

const DEMO_BOARD: Board = { cols: 30, rows: 20, stripDirection: 'horizontal' };

export function App() {
  const { t, i18n } = useTranslation();
  const [stripDirection, setStripDirection] = useState<StripDirection>(DEMO_BOARD.stripDirection);
  const [view, setView] = useState<Side>('top');
  const [hover, setHover] = useState<GridPos | null>(null);

  const board: Board = { ...DEMO_BOARD, stripDirection };

  return (
    <div className="app">
      <header className="toolbar">
        <h1>{t('app.title')}</h1>
        <span className="tagline">{t('app.tagline')}</span>
        <span className="spacer" />
        <select
          aria-label={t('board.stripDirection.label')}
          value={stripDirection}
          onChange={(e) => setStripDirection(e.target.value as StripDirection)}
        >
          <option value="horizontal">{t('board.stripDirection.horizontal')}</option>
          <option value="vertical">{t('board.stripDirection.vertical')}</option>
        </select>
        <select
          aria-label={t('board.view.label')}
          value={view}
          onChange={(e) => setView(e.target.value as Side)}
        >
          <option value="top">{t('board.view.top')}</option>
          <option value="bottom">{t('board.view.bottom')}</option>
        </select>
        <label>
          {t('language.label')}{' '}
          <select
            value={i18n.resolvedLanguage}
            onChange={(e) => void i18n.changeLanguage(e.target.value)}
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code} lang={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
      </header>

      <main className="canvas">
        <BoardView
          board={board}
          view={view}
          title={t('board.title')}
          hover={hover}
          onHoverChange={setHover}
        />
      </main>

      <footer className="statusbar">
        <span>{t('board.size', { cols: board.cols, rows: board.rows })}</span>
        <span>{hover ? t('status.hole', { label: holeLabel(hover) }) : t('status.noHole')}</span>
      </footer>
    </div>
  );
}
