import { CircuitBoard, ListChecks, type LucideIcon, Workflow } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { uiStore, useUiStore } from '../store/uiStore';

type ViewTab = 'board' | 'schematic' | 'assembly';

const TABS: readonly { readonly id: ViewTab; readonly Icon: LucideIcon }[] = [
  { id: 'board', Icon: CircuitBoard },
  { id: 'schematic', Icon: Workflow },
  { id: 'assembly', Icon: ListChecks },
];

function show(tab: ViewTab) {
  const ui = uiStore.getState();
  if (tab === 'assembly') {
    ui.setAssembly(true);
  } else {
    ui.setAssembly(false);
    ui.setMainView(tab);
  }
}

/**
 * Switches the main area between board, schematic and assembly. Assembly is a
 * mode of the board in the store (`assembly` next to `mainView`), but it is
 * one of three views for the user. S toggles board and schematic.
 */
export function MainViewSwitch() {
  const { t } = useTranslation();
  const mainView = useUiStore((s) => s.mainView);
  const assembly = useUiStore((s) => s.assembly);
  const current: ViewTab = mainView === 'schematic' ? 'schematic' : assembly ? 'assembly' : 'board';
  return (
    <fieldset className="segmented" aria-label={t('mainView.label')}>
      {TABS.map(({ id, Icon }) => (
        <button
          key={id}
          type="button"
          className={current === id ? 'active' : undefined}
          aria-pressed={current === id}
          title={id === 'assembly' ? t('assembly.buttonHint') : t('mainView.hint')}
          onClick={() => show(id)}
        >
          <Icon aria-hidden="true" />
          {t(`mainView.${id}`)}
        </button>
      ))}
    </fieldset>
  );
}
