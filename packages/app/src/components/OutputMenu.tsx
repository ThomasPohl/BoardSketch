import { Download } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExportImageDialog } from '../board/ExportImageDialog';
import { PrintDialog } from '../board/PrintBoard';
import { ShoppingList } from '../panels/ShoppingList';
import {
  exportKicad,
  exportSchematicSvg,
  exportSpice,
  printSchematic,
  schematicSvgElement,
} from '../schematic/exports';
import { useSchematic } from '../store/derived';
import { useUiStore } from '../store/uiStore';
import { Menu, type MenuItem } from './Menu';

type OutputDialog = 'image' | 'print' | 'shopping';

/**
 * Everything that leaves the app, in one menu in the header: the entries of
 * the current view first (board image and print, or the schematic exports),
 * then the shopping list, which belongs to the whole document.
 */
function OutputMenuBase({
  viewItems,
}: {
  viewItems: (open: (dialog: OutputDialog) => void) => readonly MenuItem[];
}) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<OutputDialog | null>(null);
  const first = viewItems(setDialog);
  const items: readonly MenuItem[] = [
    ...first,
    {
      id: 'shopping',
      label: t('bom.button'),
      title: t('bom.buttonHint'),
      onSelect: () => setDialog('shopping'),
      separated: first.length > 0,
    },
  ];
  const close = () => setDialog(null);
  return (
    <>
      <Menu
        label={t('toolbar.output')}
        title={t('toolbar.outputHint')}
        icon={<Download aria-hidden="true" />}
        align="end"
        items={items}
      />
      {dialog === 'image' && <ExportImageDialog onClose={close} />}
      {dialog === 'print' && <PrintDialog onClose={close} />}
      {dialog === 'shopping' && <ShoppingList onClose={close} />}
    </>
  );
}

function BoardOutput() {
  const { t } = useTranslation();
  return (
    <OutputMenuBase
      viewItems={(open) => [
        {
          id: 'image',
          label: t('export.button'),
          title: t('export.buttonHint'),
          onSelect: () => open('image'),
        },
        {
          id: 'print',
          label: t('print.button'),
          title: t('print.buttonHint'),
          onSelect: () => open('print'),
        },
      ]}
    />
  );
}

function SchematicOutput() {
  const { t } = useTranslation();
  const layout = useSchematic();
  return (
    <OutputMenuBase
      viewItems={() => [
        {
          id: 'svg',
          label: t('schematic.svg'),
          title: t('schematic.svgHint'),
          onSelect: () => exportSchematicSvg(schematicSvgElement(), layout, t),
        },
        {
          id: 'kicad',
          label: t('schematic.kicad'),
          title: t('schematic.kicadHint'),
          onSelect: () => exportKicad(layout, t),
        },
        {
          id: 'spice',
          label: t('schematic.spice'),
          title: t('schematic.spiceHint'),
          onSelect: () => exportSpice(layout, t),
        },
        { id: 'print', label: t('schematic.print'), onSelect: printSchematic },
      ]}
    />
  );
}

export function OutputMenu() {
  const mainView = useUiStore((s) => s.mainView);
  return mainView === 'schematic' ? <SchematicOutput /> : <BoardOutput />;
}
