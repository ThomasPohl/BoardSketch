import { de } from '../locales/de';
import { en } from '../locales/en';

/**
 * Supported languages. To add one: create `locales/<code>.ts` satisfying
 * `Translation`, then add it here. `label` is the endonym and is not translated.
 */
export const LANGUAGES = [
  { code: 'en', label: 'English', resources: en },
  { code: 'de', label: 'Deutsch', resources: de },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]['code'];

export const FALLBACK_LANGUAGE: LanguageCode = 'en';
