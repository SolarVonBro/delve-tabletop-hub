import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { indentWithTab } from '@codemirror/commands';
import { html } from '@codemirror/lang-html';
import { json, jsonParseLinter } from '@codemirror/lang-json';
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { linter } from '@codemirror/lint';
import { EditorState, type Extension } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { EditorView, basicSetup } from 'codemirror';

/**
 * The code editor of rule elements (`item/base/sheet/codemirror.ts`). It is read only when an editor is
 * opened, and imports nothing of ours: a part shared with the system would be loaded twice.
 */
export interface CodeEditorOptions {
  readonly parent: HTMLElement;
  readonly doc: string;
  readonly language: 'json' | 'html';
  readonly label: string;
  readonly readonly?: boolean;
  /** Fields that a rule can have, and the kinds of rules: both are offered while typing. */
  readonly fields?: readonly string[];
  readonly kinds?: readonly string[];
  /** Texts of the editor itself by the English ones. */
  readonly phrases?: Readonly<Record<string, string>>;
  readonly onChange: (text: string) => void;
}
export interface CodeEditor {
  setText(text: string): void;
  focus(): void;
  destroy(): void;
}

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolveInner']>;

/** Path of the field a place of the text belongs to; `null` where nothing can be offered. */
function pathOf(context: CompletionContext, at: SyntaxNode): string | null {
  // While a property is being typed, the path is that of what it is in
  const node = at.type.name === 'PropertyName' && at.parent ? at.parent : at;
  const { parent } = node;
  if (!parent || parent.type.name === 'JsonText') return '';
  let name: string | undefined;
  switch (parent.type.name) {
    case 'Object':
      name = !parent.parent || parent.parent.type.name === 'JsonText' ? '' : '.';
      break;
    case 'Property':
      name = /^"([^"]*)"/.exec(context.state.sliceDoc(parent.from, parent.to))?.[1];
      break;
    case 'Array':
      name = '[]';
  }
  const base = name === undefined ? null : pathOf(context, parent);
  return base === null ? null : base + name;
}

export const offers =
  (fields: readonly string[], kinds: readonly string[]) =>
  (context: CompletionContext): CompletionResult | null => {
    const node = syntaxTree(context.state).resolveInner(context.pos, -1);
    const isProperty = node.name === 'Object' || node.name === 'PropertyName';
    const isValue = !isProperty && (node.name === 'Property' || node.parent?.name === 'Property');
    if (!isProperty && !isValue) return null;
    const path = pathOf(context, node);
    const offered = isProperty ? (path === '' ? fields : []) : path === 'key' ? kinds : [];
    if (offered.length === 0) return null;
    // Right after a bracket or a colon the name is put in, a part of it is replaced
    const isTyped = node.name === 'PropertyName' || node.name === 'String';
    return {
      from: isTyped ? node.from : context.pos,
      to: isTyped ? node.to : context.pos,
      options: offered.map((it) => ({ label: `"${it}"` })),
    };
  };

const colors = HighlightStyle.define([
  { tag: [tags.propertyName, tags.attributeName], color: 'var(--dui-accent)' },
  { tag: [tags.string, tags.attributeValue], color: 'var(--dui-success)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--dui-info)' },
  { tag: [tags.tagName, tags.angleBracket], color: 'var(--dui-info)' },
  { tag: tags.comment, color: 'var(--dui-text-muted)' },
  { tag: tags.invalid, color: 'var(--dui-danger)' },
]);

const look = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--dui-text)',
    backgroundColor: 'var(--dui-sunken)',
    fontSize: 'var(--dui-text-sm)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--dui-font-mono)', overflow: 'auto' },
  '.cm-content': { caretColor: 'var(--dui-text)', outline: 'none', boxShadow: 'none' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--dui-text)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
    { backgroundColor: 'var(--dui-accent-soft)' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--dui-hover)' },
  '.cm-gutters': {
    color: 'var(--dui-text-muted)',
    backgroundColor: 'transparent',
    borderRight: '1px solid var(--dui-divider)',
  },
  '.cm-foldPlaceholder': { color: 'var(--dui-text-muted)', backgroundColor: 'transparent' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--dui-accent-soft)' },
  '.cm-tooltip, .cm-panels': {
    color: 'var(--dui-text)',
    backgroundColor: 'var(--dui-overlay)',
    border: '1px solid var(--dui-border)',
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    color: 'var(--dui-text)',
    backgroundColor: 'var(--dui-accent-soft)',
  },
  '.cm-textfield, .cm-button': {
    color: 'var(--dui-text)',
    background: 'var(--dui-sunken)',
    border: '1px solid var(--dui-border)',
  },
});

export function createCodeEditor(options: CodeEditorOptions): CodeEditor {
  const { parent, doc, language, fields = [], kinds = [], phrases = {}, onChange } = options;
  const languages: Extension[] =
    language === 'html'
      ? [html()]
      : [json(), linter(jsonParseLinter()), autocompletion({ override: [offers(fields, kinds)] })];
  const view = new EditorView({
    parent,
    doc,
    extensions: [
      basicSetup,
      keymap.of([indentWithTab]),
      ...languages,
      syntaxHighlighting(colors),
      look,
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': options.label }),
      EditorState.phrases.of(phrases),
      EditorState.readOnly.of(options.readonly ?? false),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) onChange(update.state.doc.toString());
      }),
    ],
  });
  return {
    setText: (text) =>
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }),
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}
