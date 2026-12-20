<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';
import { EditorContent, useEditor } from '@tiptap/vue-3';
import { Node, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';

/**
 * Custom TipTap block node matching Foundry / Delve Wiki `<section class="secret">`.
 * Isolated by host ACL (`stripSecretHtml`) so players never receive secret HTML.
 */
const SecretBlock = Node.create({
  name: 'secretBlock',
  group: 'block',
  content: 'block+',
  defining: true,
  parseHTML() {
    return [{ tag: 'section.secret' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['section', mergeAttributes(HTMLAttributes, { class: 'secret' }), 0];
  },
});

const props = defineProps<{
  modelValue: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [html: string];
}>();

const { t } = useI18n();

const editor = useEditor({
  content: props.modelValue,
  extensions: [StarterKit, SecretBlock],
  onUpdate: ({ editor: ed }) => {
    emit('update:modelValue', ed.getHTML());
  },
});

watch(
  () => props.modelValue,
  (next) => {
    const ed = editor.value;
    if (!ed) return;
    if (ed.getHTML() !== next) {
      ed.commands.setContent(next, { emitUpdate: false });
    }
  },
);

onBeforeUnmount(() => {
  editor.value?.destroy();
});

function insertSecret(): void {
  const ed = editor.value;
  if (!ed) return;
  ed.chain()
    .focus()
    .insertContent(`<section class="secret"><p>${t('docs.journal.secretBadge')}</p></section>`)
    .run();
}

function insertToken(snippet: string): void {
  editor.value?.chain().focus().insertContent(snippet).run();
}
</script>

<template>
  <div v-if="editor" class="tiptap-wrap">
    <div class="tiptap-bar" role="toolbar" :aria-label="t('docs.journal.modeEdit')">
      <button
        v-tooltip="t('docs.journal.toolbar.bold')"
        type="button"
        class="tb-btn"
        :class="{ on: editor.isActive('bold') }"
        :aria-label="t('docs.journal.toolbar.bold')"
        @click="editor.chain().focus().toggleBold().run()"
      >
        <DuiIcon name="bold" :size="14" />
      </button>
      <button
        v-tooltip="t('docs.journal.toolbar.italic')"
        type="button"
        class="tb-btn"
        :class="{ on: editor.isActive('italic') }"
        :aria-label="t('docs.journal.toolbar.italic')"
        @click="editor.chain().focus().toggleItalic().run()"
      >
        <DuiIcon name="italic" :size="14" />
      </button>
      <button
        v-tooltip="t('docs.journal.toolbar.strike')"
        type="button"
        class="tb-btn"
        :class="{ on: editor.isActive('strike') }"
        :aria-label="t('docs.journal.toolbar.strike')"
        @click="editor.chain().focus().toggleStrike().run()"
      >
        <DuiIcon name="strikethrough" :size="14" />
      </button>

      <span class="tb-sep" aria-hidden="true" />

      <button
        v-tooltip="t('docs.journal.toolbar.h1')"
        type="button"
        class="tb-btn"
        :class="{ on: editor.isActive('heading', { level: 1 }) }"
        :aria-label="t('docs.journal.toolbar.h1')"
        @click="editor.chain().focus().toggleHeading({ level: 1 }).run()"
      >
        <DuiIcon name="heading-1" :size="14" />
      </button>
      <button
        v-tooltip="t('docs.journal.toolbar.h2')"
        type="button"
        class="tb-btn"
        :class="{ on: editor.isActive('heading', { level: 2 }) }"
        :aria-label="t('docs.journal.toolbar.h2')"
        @click="editor.chain().focus().toggleHeading({ level: 2 }).run()"
      >
        <DuiIcon name="heading-2" :size="14" />
      </button>
      <button
        v-tooltip="t('docs.journal.toolbar.h3')"
        type="button"
        class="tb-btn"
        :class="{ on: editor.isActive('heading', { level: 3 }) }"
        :aria-label="t('docs.journal.toolbar.h3')"
        @click="editor.chain().focus().toggleHeading({ level: 3 }).run()"
      >
        <DuiIcon name="heading-3" :size="14" />
      </button>

      <span class="tb-sep" aria-hidden="true" />

      <button
        v-tooltip="t('docs.journal.toolbar.bulletList')"
        type="button"
        class="tb-btn"
        :class="{ on: editor.isActive('bulletList') }"
        :aria-label="t('docs.journal.toolbar.bulletList')"
        @click="editor.chain().focus().toggleBulletList().run()"
      >
        <DuiIcon name="list" :size="14" />
      </button>
      <button
        v-tooltip="t('docs.journal.toolbar.orderedList')"
        type="button"
        class="tb-btn"
        :class="{ on: editor.isActive('orderedList') }"
        :aria-label="t('docs.journal.toolbar.orderedList')"
        @click="editor.chain().focus().toggleOrderedList().run()"
      >
        <DuiIcon name="list-ordered" :size="14" />
      </button>
      <button
        v-tooltip="t('docs.journal.toolbar.quote')"
        type="button"
        class="tb-btn"
        :class="{ on: editor.isActive('blockquote') }"
        :aria-label="t('docs.journal.toolbar.quote')"
        @click="editor.chain().focus().toggleBlockquote().run()"
      >
        <DuiIcon name="quote" :size="14" />
      </button>
      <button
        v-tooltip="t('docs.journal.toolbar.code')"
        type="button"
        class="tb-btn"
        :class="{ on: editor.isActive('codeBlock') }"
        :aria-label="t('docs.journal.toolbar.code')"
        @click="editor.chain().focus().toggleCodeBlock().run()"
      >
        <DuiIcon name="code" :size="14" />
      </button>

      <span class="tb-sep" aria-hidden="true" />

      <button
        v-tooltip="t('docs.journal.toolbar.insertSecret')"
        type="button"
        class="tb-chip"
        @click="insertSecret"
      >
        <DuiIcon name="eye-off" :size="13" />
        <span>{{ t('docs.journal.toolbar.insertSecret') }}</span>
      </button>
      <button
        v-tooltip="t('docs.journal.toolbar.insertRoll')"
        type="button"
        class="tb-chip"
        @click="insertToken(' [[/r 1d20]] ')"
      >
        <DuiIcon name="dices" :size="13" />
        <span>{{ t('docs.journal.toolbar.insertRoll') }}</span>
      </button>
      <button
        v-tooltip="t('docs.journal.toolbar.insertCheck')"
        type="button"
        class="tb-chip"
        @click="insertToken(' @Check[type:perception|dc:15] ')"
      >
        <span>{{ t('docs.journal.toolbar.insertCheck') }}</span>
      </button>
      <button
        v-tooltip="t('docs.journal.toolbar.insertDamage')"
        type="button"
        class="tb-chip"
        @click="insertToken(' @Damage[2d6] ')"
      >
        <span>{{ t('docs.journal.toolbar.insertDamage') }}</span>
      </button>
    </div>

    <EditorContent :editor="editor" class="tiptap-body" />
  </div>
</template>

<style scoped>
.tiptap-wrap {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 220px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-md);
  background: var(--dui-bg);
  overflow: hidden;
}

.tiptap-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px;
  padding: 5px 6px;
  border-bottom: 1px solid var(--dui-border);
  background: var(--dui-bg-elevated);
}

.tb-btn,
.tb-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
  padding: 0 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--dui-text-muted);
  font-size: 11px;
  cursor: pointer;
}

.tb-btn:hover,
.tb-chip:hover {
  background: var(--dui-bg-surface);
  color: var(--dui-text);
  border-color: var(--dui-border);
}

.tb-btn.on {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  border-color: var(--dui-accent);
}

.tb-sep {
  width: 1px;
  height: 16px;
  background: var(--dui-border);
  margin: 0 2px;
}

.tiptap-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 12px 14px;
  font-family: var(--dui-font-reading, Literata, Georgia, serif);
  font-size: var(--dui-text-md);
  line-height: 1.6;
  color: var(--dui-text);
}

.tiptap-body :deep(.ProseMirror) {
  min-height: 180px;
  outline: none;
}

.tiptap-body :deep(section.secret) {
  margin: 10px 0;
  padding: 8px 12px;
  border-left: 3px solid var(--dui-warning);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-warning-soft);
}
</style>
