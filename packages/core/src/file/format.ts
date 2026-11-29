import type { BoardDocument } from '../model/document';

export const FILE_FORMAT = 'boardsketch';
export const FILE_VERSION = 1;
export const FILE_EXTENSION = '.boardsketch.json';

export interface BoardSketchFile {
  readonly format: typeof FILE_FORMAT;
  readonly version: typeof FILE_VERSION;
  readonly meta: {
    readonly title?: string;
    /** ISO 8601 */
    readonly created: string;
    /** ISO 8601 */
    readonly modified: string;
    /** e.g. "BoardSketch 0.1.0" */
    readonly generator: string;
  };
  readonly document: BoardDocument;
}
