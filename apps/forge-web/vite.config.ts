import react from '@vitejs/plugin-react';
import { readFile } from 'node:fs/promises';
import { defineConfig, type Plugin } from 'vite';

/**
 * Sur ordinateur, Tauri gèle `Object.prototype` (freezePrototype, ADR-028). Monaco écrit
 * `KeyCodeUtils.toString = toString` sur des objets simples : une affectation interdite quand
 * le prototype est gelé. On la réécrit en `Object.defineProperty(…)`, strictement équivalent,
 * plutôt que de retirer la protection.
 */
const MONACO = /monaco-editor[\\/]esm[\\/]/;
const ASSIGN = /^(\s*)([A-Za-z_$][\w$]*)\.(toString|valueOf|toLocaleString)\s*=\s*([^;\n]+);[ \t]*$/gm;
/**
 * Tables indexées par des mots du langage (« constructor », « toString »…) : on définit la clé
 * au lieu de l'affecter, ce que le prototype gelé autorise (Monaco garde `hasOwnProperty`). Chaque correctif
 * doit s'appliquer : si Monaco change, la construction échoue et on le revoit.
 */
const PATCHES: { file: RegExp; from: string; to: string }[] = [
  {
    file: /monarch[\/]monarchCompile\.js$/,
    from: '        result[e] = true;',
    to: '        Object.defineProperty(result, e, { value: true, writable: true, configurable: true, enumerable: true });',
  },
];

export function rewriteFrozenAssignments(code: string, id = ''): string {
  let out = code.replace(ASSIGN, (_m, indent: string, target: string, prop: string, value: string) => `${indent}Object.defineProperty(${target}, '${prop}', { value: ${value}, writable: true, configurable: true, enumerable: true });`);
  for (const p of PATCHES) {
    if (!p.file.test(id)) continue;
    if (!out.includes(p.from)) throw new Error(`Correctif Monaco non applicable à ${id} : vérifier la compatibilité avec « freezePrototype ».`);
    out = out.replace(p.from, p.to);
  }
  return out;
}

function monacoFrozenPrototype(): Plugin {
  return {
    name: 'forge:monaco-frozen-prototype',
    enforce: 'pre',
    transform(code, id) {
      if (!MONACO.test(id)) return null;
      const out = rewriteFrozenAssignments(code, id);
      return out === code ? null : { code: out, map: null };
    },
  };
}

export default defineConfig({
  plugins: [react(), monacoFrozenPrototype()],
  server: { port: 3001, host: '0.0.0.0' },
  optimizeDeps: {
    esbuildOptions: {
      // Même réécriture en développement (dépendances pré-empaquetées par esbuild).
      plugins: [
        {
          name: 'forge:monaco-frozen-prototype',
          setup(build) {
            build.onLoad({ filter: /monaco-editor[\\/]esm[\\/].*\.js$/ }, async (args) => ({ contents: rewriteFrozenAssignments(await readFile(args.path, 'utf8'), args.path), loader: 'js' }));
          },
        },
      ],
    },
  },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // Chaque module Forge est un fichier séparé, chargé à son activation.
    // Monaco (éditeur de code) est volontairement lourd : chargé seulement à l'ouverture du Code Studio.
    chunkSizeWarningLimit: 300,
  },
});
