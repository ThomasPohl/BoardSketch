import { zoomAt } from '../board/camera';
import { documentStore } from '../store/documentStore';
import { uiStore } from '../store/uiStore';

/** Zooms the board around the centre of the visible area. */
export function zoomBy(factor: number) {
  const ui = uiStore.getState();
  const { board } = documentStore.getState().history.present;
  const c = ui.camera;
  const cx = c ? c.cx : (board.cols - 1) / 2;
  const cy = c ? c.cy : (board.rows - 1) / 2;
  ui.setCamera(zoomAt(board, c, factor, cx, cy));
}

/** Shows the whole board. */
export const fitView = () => uiStore.getState().setCamera(null);
