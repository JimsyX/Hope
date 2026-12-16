import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blueprintJsonSchema, manifestJsonSchema } from '@eco/contracts';

// Les JSON Schema publiés dans docs/schemas doivent toujours correspondre aux contrats.
// Pour les régénérer : pnpm schemas
const DIR = join(import.meta.dirname, '../../../docs/schemas');
const SCHEMAS = {
  'blueprint-1.0.0.schema.json': blueprintJsonSchema,
  'module-manifest-2.schema.json': manifestJsonSchema,
};

describe('JSON Schema publiés', () => {
  for (const [file, make] of Object.entries(SCHEMAS)) {
    it(`${file} est à jour`, () => {
      const expected = `${JSON.stringify(make(), null, 2)}\n`;
      if (process.env.UPDATE_SCHEMAS) writeFileSync(join(DIR, file), expected);
      expect(readFileSync(join(DIR, file), 'utf8')).toBe(expected);
    });
  }
});
