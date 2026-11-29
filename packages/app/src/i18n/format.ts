import { GRID_PITCH_MM, type ParamDef, type ParamValue } from '@board-sketch/core';

/** Millimetres without trailing zeros: 2.54, 5.08, 10.16, 6.3. */
export const mm = (n: number) => n.toFixed(2).replace(/\.?0+$/, '');

/** Power ratings as printed in catalogues. */
const WATT_FRACTIONS: Readonly<Record<string, string>> = {
  '0.125': '1/8',
  '0.25': '1/4',
  '0.5': '1/2',
};

/** Tolerance that goes with the number of resistor colour bands. */
const BAND_TOLERANCE: Readonly<Record<string, string>> = { '4': '±5 %', '5': '±1 %' };

/** Parameter value as shown in selects and in the shopping list. */
export function optionLabel(def: Pick<ParamDef, 'key' | 'unit'>, value: ParamValue): string {
  if (def.unit === 'grid' && typeof value === 'number') {
    return `${value} (${mm(value * GRID_PITCH_MM)} mm)`;
  }
  if (def.unit === 'W') {
    return `${WATT_FRACTIONS[String(value)] ?? value} W`;
  }
  if (def.key === 'bands' && BAND_TOLERANCE[String(value)]) {
    return `${value} (${BAND_TOLERANCE[String(value)]})`;
  }
  return def.unit === 'mm' ? `${value} mm` : String(value);
}

const SI_PREFIXES = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
] as const;

/** Resistance with SI prefix in the UI language, e.g. "4,7 kΩ". */
export function formatOhms(ohms: number, language: string): string {
  const [factor, prefix] = SI_PREFIXES.find(([f]) => ohms >= f) ?? [1, ''];
  const n = new Intl.NumberFormat(language, { maximumFractionDigits: 3 }).format(ohms / factor);
  return `${n} ${prefix}Ω`;
}
