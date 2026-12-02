import {
  type BandColor,
  type BoardType,
  BUILTIN_FOOTPRINTS,
  type ConflictKind,
  type FileError,
  type FootprintCategory,
  type FootprintProblem,
  type SchematicWarningKind,
} from '@board-sketch/core';
import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../i18n/languages';
import { en } from './en';

// Compile-time: every conflict kind, category and file error from core has a text.
const _conflicts: Record<ConflictKind, string> = en.conflict;
const _categories: Record<FootprintCategory, string> = en.footprint.category;
const _fileErrors: Record<FileError['kind'], string> = en.notice.fileError;
const _bandColors: Record<BandColor, string> = en.resistor.color;
const _boardTypes: Record<BoardType, string> = en.board.typeHint;
const _footprintProblems: Record<FootprintProblem, string> = en.footprintEditor.problem;
const _schematicWarnings: Record<SchematicWarningKind, string> = en.schematic.warning;

describe('translations', () => {
  it.each(LANGUAGES.map((l) => [l.code, l.resources] as const))(
    '%s covers all built-in footprints and parameters',
    (_code, t) => {
      const footprints = t.footprint as unknown as Record<string, { name?: string }>;
      const params = t.footprint.param as Record<string, string>;
      for (const def of BUILTIN_FOOTPRINTS) {
        expect(footprints[def.id]?.name, def.id).toBeTruthy();
        for (const p of def.params) {
          expect(params[p.key], `${def.id}.${p.key}`).toBeTruthy();
        }
      }
    },
  );
});
