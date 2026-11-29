import type { ComponentInstance } from '../model/document';
import type { FootprintSymbol, ParamValues } from '../model/footprint';

/*
 * Parts: concrete components with a known pinout, used to draw a meaningful
 * schematic symbol for footprints whose pins do not say what they do
 * (TO-92, TO-220, DIP). Part names are product names and are not translated.
 */

/** Electrical role of a pin; `gnd` and `supply` pins name and draw power nets. */
export type PinRole = 'gnd' | 'supply' | 'in' | 'out' | 'passive';

/** Side of a box symbol on which a pin sits. */
export type BoxSide = 'left' | 'right' | 'top' | 'bottom';

export interface PartPin {
  /** Footprint pin id ("1", "2", …). */
  readonly id: string;
  /** Pin name, e.g. "TRIG"; for fixed symbols the symbol pin id ("B", "C", "E"). */
  readonly name: string;
  readonly role?: PinRole;
  /** Only for box symbols. Pins of one side are drawn in list order (top to bottom, left to right). */
  readonly side?: BoxSide;
}

/** Symbols with a fixed drawing; everything else is drawn as a box. */
export type FixedSymbolId = FootprintSymbol | 'npn' | 'pnp' | 'nmos' | 'pmos';

export interface PartDef {
  /** Stable id, stored in `ComponentInstance.part`. */
  readonly id: string;
  /** Display name such as "BC547" (product name, not translated). */
  readonly name: string;
  readonly footprint: string;
  /** Parameters that must match, e.g. `{ pins: 8 }` for a DIP-8. */
  readonly params?: ParamValues;
  /** Recognises the part from the value (upper case, without spaces and dashes). */
  readonly match: RegExp;
  /** Fixed symbol, or `box` for a rectangle with named pins. */
  readonly symbol: FixedSymbolId | 'box';
  /** One entry per footprint pin. */
  readonly pins: readonly PartPin[];
  /** Device letter for SPICE (Q, M, X, …). */
  readonly spice: 'Q' | 'M' | 'X' | 'U';
  /** The footprint always is this product (modules): used even without a matching value. */
  readonly ofFootprint?: true;
}

const p = (id: string, name: string, role?: PinRole, side?: BoxSide): PartPin => ({
  id,
  name,
  ...(role ? { role } : {}),
  ...(side ? { side } : {}),
});

/** Three pins in a row with fixed symbol pin names, e.g. "CBE". */
function trio(order: string): PartPin[] {
  return [...order].map((name, i) => p(String(i + 1), name));
}

const dualOpAmp: PartPin[] = [
  p('1', 'OUT1', 'out', 'right'),
  p('2', 'IN1-', 'in', 'left'),
  p('3', 'IN1+', 'in', 'left'),
  p('4', 'V-', 'gnd', 'bottom'),
  p('5', 'IN2+', 'in', 'left'),
  p('6', 'IN2-', 'in', 'left'),
  p('7', 'OUT2', 'out', 'right'),
  p('8', 'V+', 'supply', 'top'),
];

const quadOpAmp: PartPin[] = [
  p('1', 'OUT1', 'out', 'right'),
  p('2', 'IN1-', 'in', 'left'),
  p('3', 'IN1+', 'in', 'left'),
  p('4', 'V+', 'supply', 'top'),
  p('5', 'IN2+', 'in', 'left'),
  p('6', 'IN2-', 'in', 'left'),
  p('7', 'OUT2', 'out', 'right'),
  p('8', 'OUT3', 'out', 'right'),
  p('9', 'IN3-', 'in', 'left'),
  p('10', 'IN3+', 'in', 'left'),
  p('11', 'V-', 'gnd', 'bottom'),
  p('12', 'IN4+', 'in', 'left'),
  p('13', 'IN4-', 'in', 'left'),
  p('14', 'OUT4', 'out', 'right'),
];

/** Built-in parts. Order matters for value recognition: the first match wins. */
export const BUILTIN_PARTS: readonly PartDef[] = [
  // --- TO-92 bipolar transistors ------------------------------------------
  {
    id: 'bc547',
    name: 'BC546–BC550',
    footprint: 'to92',
    match: /^BC54[6-9]|^BC550/,
    symbol: 'npn',
    pins: trio('CBE'),
    spice: 'Q',
  },
  {
    id: 'bc337',
    name: 'BC337/BC338',
    footprint: 'to92',
    match: /^BC33[78]/,
    symbol: 'npn',
    pins: trio('CBE'),
    spice: 'Q',
  },
  {
    id: 'bc557',
    name: 'BC556–BC560',
    footprint: 'to92',
    match: /^BC55[6-9]|^BC560/,
    symbol: 'pnp',
    pins: trio('CBE'),
    spice: 'Q',
  },
  {
    id: 'bc327',
    name: 'BC327/BC328',
    footprint: 'to92',
    match: /^BC32[78]/,
    symbol: 'pnp',
    pins: trio('CBE'),
    spice: 'Q',
  },
  {
    id: '2n3904',
    name: '2N3904 / PN2222A',
    footprint: 'to92',
    match: /^2N3904|^PN2222/,
    symbol: 'npn',
    pins: trio('EBC'),
    spice: 'Q',
  },
  {
    id: '2n3906',
    name: '2N3906 / PN2907A',
    footprint: 'to92',
    match: /^2N3906|^PN2907/,
    symbol: 'pnp',
    pins: trio('EBC'),
    spice: 'Q',
  },
  // --- TO-92 MOSFETs ------------------------------------------------------
  {
    id: '2n7000',
    name: '2N7000',
    footprint: 'to92',
    match: /^2N700[02]/,
    symbol: 'nmos',
    pins: trio('SGD'),
    spice: 'M',
  },
  {
    id: 'bs170',
    name: 'BS170',
    footprint: 'to92',
    match: /^BS170/,
    symbol: 'nmos',
    pins: trio('DGS'),
    spice: 'M',
  },
  // --- TO-92 ICs ----------------------------------------------------------
  {
    id: 'ds18b20',
    name: 'DS18B20',
    footprint: 'to92',
    match: /^DS18[BS]20/,
    symbol: 'box',
    pins: [
      p('1', 'GND', 'gnd', 'bottom'),
      p('2', 'DQ', 'out', 'right'),
      p('3', 'VDD', 'supply', 'top'),
    ],
    spice: 'X',
  },
  {
    id: '78l05',
    name: '78L05 (TO-92)',
    footprint: 'to92',
    match: /^(L|MC|UA)?78L\d/,
    symbol: 'box',
    pins: [
      p('1', 'OUT', 'out', 'right'),
      p('2', 'GND', 'gnd', 'bottom'),
      p('3', 'IN', 'in', 'left'),
    ],
    spice: 'X',
  },
  // --- TO-126 -------------------------------------------------------------
  {
    id: 'bd139',
    name: 'BD135/BD137/BD139',
    footprint: 'to126',
    match: /^BD13[579]/,
    symbol: 'npn',
    pins: trio('ECB'),
    spice: 'Q',
  },
  {
    id: 'bd140',
    name: 'BD136/BD138/BD140',
    footprint: 'to126',
    match: /^BD1(36|38|40)/,
    symbol: 'pnp',
    pins: trio('ECB'),
    spice: 'Q',
  },
  // --- TO-220 -------------------------------------------------------------
  {
    id: 'irlz44n',
    name: 'IRLZ44N / IRF540N / IRFZ44N',
    footprint: 'to220',
    match: /^IRL?Z44|^IRF5[34]0|^IRF3205|^IRLB/,
    symbol: 'nmos',
    pins: trio('GDS'),
    spice: 'M',
  },
  {
    id: 'irf9540',
    name: 'IRF9540 / IRF9Z34',
    footprint: 'to220',
    match: /^IRF9/,
    symbol: 'pmos',
    pins: trio('GDS'),
    spice: 'M',
  },
  {
    id: 'tip120',
    name: 'TIP120–122 / TIP31 / TIP41',
    footprint: 'to220',
    match: /^TIP12[0-2]|^TIP3[15]|^TIP41/,
    symbol: 'npn',
    pins: trio('BCE'),
    spice: 'Q',
  },
  {
    id: 'tip125',
    name: 'TIP125–127 / TIP32 / TIP42',
    footprint: 'to220',
    match: /^TIP12[5-7]|^TIP3[26]|^TIP42/,
    symbol: 'pnp',
    pins: trio('BCE'),
    spice: 'Q',
  },
  {
    id: '7805',
    name: '78xx (7805, 7812, …)',
    footprint: 'to220',
    match: /^(L|LM|MC|UA|KA)?78(0[5-9]|1[0-5]|18|24)/,
    symbol: 'box',
    pins: [
      p('1', 'IN', 'in', 'left'),
      p('2', 'GND', 'gnd', 'bottom'),
      p('3', 'OUT', 'out', 'right'),
    ],
    spice: 'X',
  },
  {
    id: 'lm317',
    name: 'LM317',
    footprint: 'to220',
    match: /^LM317/,
    symbol: 'box',
    pins: [
      p('1', 'ADJ', 'in', 'bottom'),
      p('2', 'OUT', 'out', 'right'),
      p('3', 'IN', 'in', 'left'),
    ],
    spice: 'X',
  },
  // --- DIP ----------------------------------------------------------------
  {
    id: 'ne555',
    name: 'NE555 / LM555 / TLC555',
    footprint: 'dip',
    params: { pins: 8 },
    match: /^(NE|SE|LM|TLC|ICM7|NA|SA)?555/,
    symbol: 'box',
    pins: [
      p('1', 'GND', 'gnd', 'bottom'),
      p('2', 'TRIG', 'in', 'left'),
      p('3', 'OUT', 'out', 'right'),
      p('4', 'RESET', 'in', 'left'),
      p('5', 'CTRL', 'in', 'left'),
      p('6', 'THR', 'in', 'left'),
      p('7', 'DIS', 'out', 'right'),
      p('8', 'VCC', 'supply', 'top'),
    ],
    spice: 'X',
  },
  {
    id: 'lm358',
    name: 'LM358 / TL072 / NE5532 (dual op-amp)',
    footprint: 'dip',
    params: { pins: 8 },
    match: /^(LM|LM2|LM2904|MC)?358|^LM2904|^TL0[678]2|^NE5532|^MCP6002|^OPA2/,
    symbol: 'box',
    pins: dualOpAmp,
    spice: 'X',
  },
  {
    id: 'lm393',
    name: 'LM393 / LM2903 (dual comparator)',
    footprint: 'dip',
    params: { pins: 8 },
    match: /^(LM|LM2|MC)?393|^LM2903/,
    symbol: 'box',
    pins: [
      p('1', 'OUT1', 'out', 'right'),
      p('2', 'IN1-', 'in', 'left'),
      p('3', 'IN1+', 'in', 'left'),
      p('4', 'GND', 'gnd', 'bottom'),
      p('5', 'IN2+', 'in', 'left'),
      p('6', 'IN2-', 'in', 'left'),
      p('7', 'OUT2', 'out', 'right'),
      p('8', 'VCC', 'supply', 'top'),
    ],
    spice: 'X',
  },
  {
    id: 'lm324',
    name: 'LM324 / TL074 (quad op-amp)',
    footprint: 'dip',
    params: { pins: 14 },
    match: /^(LM)?324|^LM2902|^TL0[678]4|^MCP6004/,
    symbol: 'box',
    pins: quadOpAmp,
    spice: 'X',
  },
  {
    id: 'attiny85',
    name: 'ATtiny25/45/85',
    footprint: 'dip',
    params: { pins: 8 },
    match: /^ATTINY[248]5/,
    symbol: 'box',
    pins: [
      p('1', 'PB5', 'passive', 'left'),
      p('2', 'PB3', 'passive', 'left'),
      p('3', 'PB4', 'passive', 'left'),
      p('4', 'GND', 'gnd', 'bottom'),
      p('5', 'PB0', 'passive', 'right'),
      p('6', 'PB1', 'passive', 'right'),
      p('7', 'PB2', 'passive', 'right'),
      p('8', 'VCC', 'supply', 'top'),
    ],
    spice: 'X',
  },
  {
    id: 'pc817',
    name: 'PC817 (optocoupler)',
    footprint: 'dip',
    params: { pins: 4 },
    match: /^PC817|^EL817|^LTV817/,
    symbol: 'box',
    pins: [
      p('1', 'A', 'in', 'left'),
      p('2', 'K', 'in', 'left'),
      p('3', 'E', 'out', 'right'),
      p('4', 'C', 'out', 'right'),
    ],
    spice: 'X',
  },
  // --- Modules ------------------------------------------------------------
  {
    id: 'arduino-nano',
    name: 'Arduino Nano',
    footprint: 'arduino-nano',
    match: /^(ARDUINO)?NANO/,
    symbol: 'box',
    pins: [
      p('1', 'D1/TX', 'passive', 'left'),
      p('2', 'D0/RX', 'passive', 'left'),
      p('3', 'RESET', 'in', 'left'),
      p('4', 'GND', 'gnd', 'bottom'),
      p('5', 'D2', 'passive', 'left'),
      p('6', 'D3', 'passive', 'left'),
      p('7', 'D4', 'passive', 'left'),
      p('8', 'D5', 'passive', 'left'),
      p('9', 'D6', 'passive', 'left'),
      p('10', 'D7', 'passive', 'left'),
      p('11', 'D8', 'passive', 'left'),
      p('12', 'D9', 'passive', 'left'),
      p('13', 'D10', 'passive', 'left'),
      p('14', 'D11', 'passive', 'left'),
      p('15', 'D12', 'passive', 'left'),
      p('16', 'D13', 'passive', 'right'),
      p('17', '3V3', 'supply', 'top'),
      p('18', 'AREF', 'in', 'right'),
      p('19', 'A0', 'passive', 'right'),
      p('20', 'A1', 'passive', 'right'),
      p('21', 'A2', 'passive', 'right'),
      p('22', 'A3', 'passive', 'right'),
      p('23', 'A4', 'passive', 'right'),
      p('24', 'A5', 'passive', 'right'),
      p('25', 'A6', 'passive', 'right'),
      p('26', 'A7', 'passive', 'right'),
      p('27', '5V', 'supply', 'top'),
      p('28', 'RESET', 'in', 'right'),
      p('29', 'GND', 'gnd', 'bottom'),
      p('30', 'VIN', 'supply', 'top'),
    ],
    spice: 'X',
    ofFootprint: true,
  },
  {
    id: 'esp32-devkit',
    name: 'ESP32 DevKit V1 (30 pins)',
    footprint: 'esp32-devkit',
    match: /^ESP32/,
    symbol: 'box',
    pins: [
      p('1', 'EN', 'in', 'left'),
      p('2', 'D36/VP', 'in', 'left'),
      p('3', 'D39/VN', 'in', 'left'),
      p('4', 'D34', 'in', 'left'),
      p('5', 'D35', 'in', 'left'),
      p('6', 'D32', 'passive', 'left'),
      p('7', 'D33', 'passive', 'left'),
      p('8', 'D25', 'passive', 'left'),
      p('9', 'D26', 'passive', 'left'),
      p('10', 'D27', 'passive', 'left'),
      p('11', 'D14', 'passive', 'left'),
      p('12', 'D12', 'passive', 'left'),
      p('13', 'D13', 'passive', 'left'),
      p('14', 'GND', 'gnd', 'bottom'),
      p('15', 'VIN', 'supply', 'top'),
      p('16', '3V3', 'supply', 'top'),
      p('17', 'GND', 'gnd', 'bottom'),
      p('18', 'D15', 'passive', 'right'),
      p('19', 'D2', 'passive', 'right'),
      p('20', 'D4', 'passive', 'right'),
      p('21', 'D16/RX2', 'passive', 'right'),
      p('22', 'D17/TX2', 'passive', 'right'),
      p('23', 'D5', 'passive', 'right'),
      p('24', 'D18', 'passive', 'right'),
      p('25', 'D19', 'passive', 'right'),
      p('26', 'D21', 'passive', 'right'),
      p('27', 'D3/RX0', 'passive', 'right'),
      p('28', 'D1/TX0', 'passive', 'right'),
      p('29', 'D22', 'passive', 'right'),
      p('30', 'D23', 'passive', 'right'),
    ],
    spice: 'X',
    ofFootprint: true,
  },
];
const PARTS_BY_ID: ReadonlyMap<string, PartDef> = new Map(BUILTIN_PARTS.map((d) => [d.id, d]));

/** Value of `ComponentInstance.part` that forces the generic symbol. */
export const NO_PART = 'none';

export function partById(id: string): PartDef | undefined {
  return PARTS_BY_ID.get(id);
}

/** Normalised value for matching: upper case, without spaces, dashes and dots. */
export function normalizePartValue(value: string): string {
  return value.toUpperCase().replace(/[\s\-_.]/g, '');
}

/** Whether a part fits a component: same footprint, matching parameters and the same pin ids. */
export function partFits(part: PartDef, component: ComponentInstance): boolean {
  if (part.footprint !== component.footprint) {
    return false;
  }
  for (const [key, value] of Object.entries(part.params ?? {})) {
    if (Number(component.params[key]) !== Number(value)) {
      return false;
    }
  }
  const ids = new Set(component.pins.map((pin) => pin.id));
  return part.pins.length === ids.size && part.pins.every((pin) => ids.has(pin.id));
}

/** Parts that fit a component, for the pinout selector. */
export function partsFor(component: ComponentInstance): PartDef[] {
  return BUILTIN_PARTS.filter((d) => partFits(d, component));
}

export type PartSource = 'chosen' | 'value' | 'footprint' | 'none';

export interface ResolvedPart {
  readonly part: PartDef | undefined;
  /**
   * `chosen` = set by the user, `value` = recognised from the value,
   * `footprint` = the only product with this footprint (a module).
   */
  readonly source: PartSource;
  /** `part` is set on the component but unknown or does not fit. */
  readonly mismatch: boolean;
}

/** The part used for the schematic of a component. */
export function resolvePart(component: ComponentInstance): ResolvedPart {
  if (component.part === NO_PART) {
    return { part: undefined, source: 'none', mismatch: false };
  }
  if (component.part !== undefined) {
    const chosen = partById(component.part);
    if (chosen && partFits(chosen, component)) {
      return { part: chosen, source: 'chosen', mismatch: false };
    }
  }
  const mismatch = component.part !== undefined;
  const value = component.value ? normalizePartValue(component.value) : '';
  if (value) {
    const found = BUILTIN_PARTS.find((d) => d.match.test(value) && partFits(d, component));
    if (found) {
      return { part: found, source: 'value', mismatch };
    }
  }
  const only = BUILTIN_PARTS.find((d) => d.ofFootprint && partFits(d, component));
  if (only) {
    return { part: only, source: 'footprint', mismatch };
  }
  return { part: undefined, source: 'none', mismatch };
}
