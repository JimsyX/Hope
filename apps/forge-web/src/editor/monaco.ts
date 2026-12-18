import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import CssWorker from 'monaco-editor/language/css/css.worker?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';
import type { EditorDiagnostic, EditorEngine, EditorInstance } from './types.ts';

// Les « workers » de Monaco sont des fichiers de l'application : rien n'est chargé depuis Internet.
self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === 'json') return new JsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker();
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new HtmlWorker();
    if (label === 'typescript' || label === 'javascript') return new TsWorker();
    return new EditorWorker();
  },
};

// Erreurs de syntaxe seulement : sans les dépendances du projet, l'analyse des types donnerait de fausses alertes.
for (const defaults of [monaco.typescript.typescriptDefaults, monaco.typescript.javascriptDefaults]) {
  defaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
}
monaco.typescript.typescriptDefaults.setCompilerOptions({ target: monaco.typescript.ScriptTarget.ES2020, jsx: monaco.typescript.JsxEmit.Preserve, allowNonTsExtensions: true });

const uriFor = (path: string) => monaco.Uri.from({ scheme: 'file', path: `/${path}` });

export const monacoEngine: EditorEngine = {
  id: 'monaco',
  label: 'Monaco',
  create(element, callbacks): EditorInstance {
    const models = new Map<string, monaco.editor.ITextModel>();
    const editor = monaco.editor.create(element, {
      theme: 'vs-dark',
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 14,
      tabSize: 2,
      scrollBeyondLastLine: false,
      model: null,
      ariaLabel: 'Éditeur de code',
    });
    const pathOf = (uri: monaco.Uri) => [...models.entries()].find(([, m]) => m.uri.toString() === uri.toString())?.[0];
    const markers = monaco.editor.onDidChangeMarkers((uris) => {
      for (const uri of uris) {
        const path = pathOf(uri);
        if (!path) continue;
        const list: EditorDiagnostic[] = monaco.editor
          .getModelMarkers({ resource: uri })
          .filter((m) => m.severity >= monaco.MarkerSeverity.Warning)
          .map((m) => ({ line: m.startLineNumber, column: m.startColumn, message: m.message, severity: m.severity === monaco.MarkerSeverity.Error ? 'error' : 'warning' }));
        callbacks.onDiagnostics?.(path, list);
      }
    });
    const model = (path: string, value: string, language: string) => {
      let m = models.get(path);
      if (!m || m.isDisposed()) {
        m = monaco.editor.getModel(uriFor(path)) ?? monaco.editor.createModel(value, language, uriFor(path));
        m.onDidChangeContent((e) => {
          if (!e.isFlush) callbacks.onChange(path, m!.getValue());
        });
        models.set(path, m);
      }
      if (m.getValue() !== value) m.setValue(value);
      return m;
    };
    return {
      open(path, value, language) {
        editor.setModel(model(path, value, language));
        editor.updateOptions({ readOnly: callbacks.readOnly?.(path) ?? false });
      },
      sync(path, value) {
        const m = models.get(path);
        if (m && m.getValue() !== value) m.setValue(value);
      },
      close(path) {
        const m = models.get(path);
        if (editor.getModel() === m) editor.setModel(null);
        m?.dispose();
        models.delete(path);
      },
      reveal(line, column = 1) {
        editor.revealLineInCenter(line);
        editor.setPosition({ lineNumber: line, column });
      },
      focus: () => editor.focus(),
      dispose() {
        markers.dispose();
        editor.dispose();
        models.forEach((m) => m.dispose());
        models.clear();
      },
    };
  },
};
