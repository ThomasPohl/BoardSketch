import { useTranslation } from 'react-i18next';
import { type MainView, uiStore, useUiStore } from '../store/uiStore';

const MAIN_VIEWS: readonly MainView[] = ['board', 'schematic'];

/** Switches the main area between board and schematic (S). */
export function MainViewSwitch() {
  const { t } = useTranslation();
  const mainView = useUiStore((s) => s.mainView);
  return (
    <fieldset className="segmented" aria-label={t('mainView.label')}>
      {MAIN_VIEWS.map((v) => (
        <button
          key={v}
          type="button"
          className={mainView === v ? 'active' : undefined}
          aria-pressed={mainView === v}
          title={t('mainView.hint')}
          onClick={() => uiStore.getState().setMainView(v)}
        >
          {t(`mainView.${v}`)}
        </button>
      ))}
    </fieldset>
  );
}
