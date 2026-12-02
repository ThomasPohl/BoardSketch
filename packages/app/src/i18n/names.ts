import type { FootprintLibrary } from '@board-sketch/core';
import type { TFunction } from 'i18next';
import { en, type Translation } from '../locales/en';

type FootprintKey = Exclude<keyof Translation['footprint'], 'category' | 'param'>;
type ParamKey = keyof Translation['footprint']['param'];

/**
 * Name of a footprint: the user's name of a custom footprint, else the
 * translated name; unknown ids (e.g. from newer files) are shown as they are.
 */
export function footprintName(t: TFunction, id: string, library?: FootprintLibrary): string {
  const custom = library?.get(id)?.name;
  if (custom !== undefined) {
    return custom;
  }
  return id in en.footprint && id !== 'category' && id !== 'param'
    ? t(`footprint.${id as FootprintKey}.name`)
    : id;
}

/** Translated parameter label; unknown keys are shown as they are. */
export function paramName(t: TFunction, key: string): string {
  return key in en.footprint.param ? t(`footprint.param.${key as ParamKey}`) : key;
}
