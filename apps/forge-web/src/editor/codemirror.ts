import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { rust } from '@codemirror/lang-rust';
import { bracketMatching, defaultHighlightStyle, indentOnInput, syntaxHighlighting, type LanguageSupport } from '@codemirror/language';
import { Annotation, EditorState, type Extension } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import type { EditorEngine, EditorInstance } from './types.ts';

const LANGUAGES: Record<string, () => LanguageSupport> = {
  typescript: () => javascript({ typescript: true, jsx: true }),
  javascript: () => javascript({ jsx: true }),
  json: () => json(),
  markdown: () => markdown(),
  css: () => css(),
  html: () => html(),
  rust: () => rust(),
};

/** Marque les changements venus du brouillon (et non de la frappe). */
const external = Annotation.define<boolean>();

const theme = EditorView.theme(
  {
    '&': { height: '100%', fontSize: '15px', backgroundColor: '#1e1e1e', color: '#d4d4d4' },
    '.cm-content': { caretColor: '#fff' },
    '.cm-gutters': { backgroundColor: '#1e1e1e', color: '#858585', border: 'none' },
    '.cm-activeLine': { backgroundColor: '#2a2d2e' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: '#264f78' },
  },
  { dark: true },
);

/** Éditeur léger et tactile (téléphones, tablettes). */
export const codemirrorEngine: EditorEngine = {
  id: 'codemirror',
  label: 'CodeMirror',
  create(element, callbacks): EditorInstance {
    const states = new Map<string, EditorState>();
    let current: string | null = null;
    const base = (path: string, language: string): Extension[] => [
      lineNumbers(),
      history(),
      drawSelection(),
      highlightActiveLine(),
      indentOnInput(),
      bracketMatching(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': 'Éditeur de code' }),
      theme,
      ...(LANGUAGES[language] ? [LANGUAGES[language]()] : []),
      ...(callbacks.readOnly?.(path) ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []),
      EditorView.updateListener.of((u) => {
        if (u.docChanged && current === path && !u.transactions.some((t) => t.annotation(external))) callbacks.onChange(path, u.state.doc.toString());
      }),
    ];
    const view = new EditorView({ parent: element });
    const replace = (value: string) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value }, annotations: external.of(true) });
    return {
      open(path, value, language) {
        if (current) states.set(current, view.state);
        current = path;
        const saved = states.get(path);
        view.setState(saved ?? EditorState.create({ doc: value, extensions: base(path, language) }));
        if (view.state.doc.toString() !== value) replace(value);
      },
      sync(path, value) {
        if (path === current) {
          if (view.state.doc.toString() !== value) replace(value);
        } else states.delete(path);
      },
      close(path) {
        states.delete(path);
        if (current === path) {
          current = null;
          view.setState(EditorState.create({ doc: '' }));
        }
      },
      reveal(line) {
        const pos = view.state.doc.line(Math.min(Math.max(line, 1), view.state.doc.lines)).from;
        view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
      },
      focus: () => view.focus(),
      dispose: () => view.destroy(),
    };
  },
};
