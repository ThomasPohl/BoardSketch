/*
 * Public API of the core package: what the app (and other front ends) may
 * use. Internal helpers stay reachable for the tests of this package through
 * their modules, but are not exported here.
 */

export { type AssemblyStep, assemblySteps, stepKey } from './assembly/steps';
export {
  type Bom,
  type BomCsvRow,
  type BomLine,
  type BomOptions,
  buildBom,
  DIP_SOCKET,
  takesIcSocket,
  toCsv,
  type WireNeed,
} from './bom/bom';
export { bodyAreas, overlappingBodies } from './check/collision';
export {
  HINT_LEVEL,
  type LayoutHint,
  type LayoutHintKind,
  type LayoutHintLevel,
} from './check/hints';
export { cutStripsUnderIcs, isDualInline, needsIcCuts, type OppositePins } from './check/ic-cuts';
export { checkLayout } from './check/layout';
export { derive, netAt } from './derive/derive';
export { type ResolvedPin, resolvePins } from './derive/pins';
export {
  addComponent,
  addWire,
  createComponent,
  EMPTY_SELECTION,
  isSelectionEmpty,
  joinedByStrip,
  moveItems,
  moveWireEnd,
  type NewComponent,
  pruneSelection,
  refreshComponentPins,
  removeItems,
  rotateItems,
  type Selection,
  setBoard,
  setComponentParams,
  setComponentPart,
  setComponentsFixed,
  setWireSide,
  toggleBlob,
  toggleCut,
  updateComponentLabels,
} from './edit/actions';
export {
  copyItems,
  FRAGMENT_FORMAT,
  FRAGMENT_VERSION,
  type Fragment,
  isFragmentEmpty,
  type PasteResult,
  parseFragment,
  pasteItems,
  rotateFragment,
  serializeFragment,
} from './edit/clipboard';
export {
  canRedo,
  canUndo,
  commit,
  createHistory,
  DEFAULT_HISTORY_LIMIT,
  type History,
  redo,
  replacePresent,
  undo,
} from './edit/history';
export {
  blobTarget,
  cutTarget,
  type HitItem,
  hitTest,
  isSelected,
  itemsInRect,
  mergeSelections,
  selectAll,
  selectionBounds,
  selectionOf,
  snap,
  toggleInSelection,
  wireEndAt,
} from './edit/hit';
export {
  insertLine,
  itemsOnLine,
  type LineAxis,
  type LineEditBlocked,
  type LineEditOk,
  type LineEditResult,
  removeLine,
} from './edit/lines';
export {
  type BoardSketchFile,
  createFile,
  FILE_EXTENSION,
  FILE_FORMAT,
  FILE_LIMITS,
  FILE_VERSION,
  type FileError,
  type FileMeta,
  FOOTPRINT_FILE_EXTENSION,
  MAX_BOARD_SIZE,
  type ParseResult,
  parseFile,
  parseFootprint,
  serializeFile,
  serializeFootprint,
  validateDocument,
} from './file/format';
export {
  BUILTIN_FOOTPRINTS,
  builtinLibrary,
  capacitorCeramic,
  capacitorElectrolytic,
  dip,
  led,
  pinHeader,
  resistorAxial,
  resistorGeometry,
} from './library/builtin';
export {
  CUSTOM_PREFIX,
  customFootprintDef,
  FOOTPRINT_CATEGORIES,
  type FootprintProblem,
  footprintProblems,
  isCustomFootprint,
  isFootprintUsed,
  libraryOf,
  newCustomFootprint,
  nextPinId,
  normalizeFootprint,
  removeCustomFootprint,
  saveCustomFootprint,
  togglePin,
} from './library/custom';
export {
  type BoxSide,
  BUILTIN_PARTS,
  type FixedSymbolId,
  NO_PART,
  type PartDef,
  type PartPin,
  type PartSource,
  type PinRole,
  partById,
  partsFor,
  type ResolvedPart,
  resolvePart,
} from './library/parts';
export {
  type BandCount,
  type ColorCode,
  colorCode,
  colorCodeOf,
  parseResistance,
} from './library/resistor-code';
export {
  BOARD_TYPE_SIZES,
  BOARD_TYPES,
  boardStrips,
  gapPartner,
  isOnBoard,
  nextAlongStrip,
  type PadKind,
  padKinds,
  presetStrips,
  sameBoard,
  stripHoles,
  takesSolderBlobs,
} from './model/board';
export type { Conflict, ConflictKind, DerivedModel, Net, Occupant } from './model/derived';
export {
  type Board,
  type BoardDocument,
  type BoardType,
  type ComponentInstance,
  type CopperStrip,
  type Cut,
  createEmptyDocument,
  type Side,
  type StripDirection,
  type Wire,
} from './model/document';
export {
  type BandColor,
  type BodyShape,
  type CustomFootprint,
  createLibrary,
  defaultParams,
  type FootprintCategory,
  type FootprintDef,
  type FootprintLibrary,
  type FootprintSymbol,
  type ParamDef,
  type ParamValue,
  type ParamValues,
  type PinDef,
  type ShapeColor,
  type ShapeStyle,
} from './model/footprint';
export type { Point, Rect } from './model/geometry';
export {
  addPos,
  colLabel,
  GRID_PITCH_MM,
  type GridPos,
  type HoleKey,
  holeKey,
  holeLabel,
  isAdjacent,
  ROTATIONS,
  type Rotation,
  rotateOffset,
  rowLabel,
  samePos,
} from './model/grid';
export type {
  ReferenceComponent,
  ReferenceNet,
  ReferenceNetlist,
  ReferenceNode,
} from './model/reference';
export {
  type CleanupOptions,
  type CleanupResult,
  cleanupLayout,
  type TrimOptions,
  trimBoard,
} from './optimize/cleanup';
export {
  type AspectChange,
  compareLayouts,
  type ImprovementOptions,
  isImprovement,
  LAYOUT_ASPECTS,
  type LayoutAspect,
  type LayoutComparison,
} from './optimize/compare';
export {
  type CircuitPin,
  connectivityKey,
  type PinGroups,
  partitionKey,
  pinGroups,
  sameCircuit,
} from './optimize/connectivity';
export { type LayoutMetrics, layoutMetrics } from './optimize/metrics';
export {
  type BoardSizeMode,
  defaultPresets,
  PLACEMENT_PRESETS,
  type PlacementOptions,
  type PlacementPreset,
  type PlacementVariant,
  type PlacementWeights,
  searchPlacements,
} from './optimize/placement';
export { type RouteOptions, type RouteResult, routeForPlacement } from './optimize/route';
export { referenceFromBoard } from './reference/capture';
export {
  type Airwire,
  compareWithReference,
  isCheckClean,
  type Open,
  type PinRef,
  type ReferenceCheck,
  type Short,
  type ValueMismatch,
} from './reference/compare';
export { setReference } from './reference/document';
export { type KicadParseResult, parseKicadNetlist } from './reference/kicad';
export { type ExportMeta, toKicadNetlist, toSpiceNetlist } from './schematic/export';
export {
  labelRect,
  layoutSchematic,
  type NetLabel,
  type PlacedPin,
  type PlacedSymbol,
  type PlacedText,
  type SchematicLayout,
  type SchematicOptions,
  type SchematicRect,
  type SchematicWire,
  schematicConnectivity,
} from './schematic/layout';
export {
  extractNetlist,
  type NetKind,
  type Netlist,
  type NetlistComponent,
  type NetlistNet,
  type NetlistNode,
  type SchematicWarning,
  type SchematicWarningKind,
} from './schematic/netlist';
export {
  type ComponentSymbol,
  type Dir,
  type SchematicShape,
  type SymbolDef,
  type SymbolPin,
  textWidth,
} from './schematic/symbols';
