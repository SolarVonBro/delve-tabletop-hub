<script setup lang="ts">
import { computed } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiIcon, DuiIconButton, useI18n } from '@delve/ui';
import type { PartyDerivedData } from '../../actors/index.js';

/** Party sheet header (`actors/party/sheet.hbs`): portrait, name, active state, visibility toggle & actions. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  derived: PartyDerivedData;
  isActiveParty: boolean;
  playerRestricted: boolean;
}>();

const emit = defineEmits<{
  'toggle-visibility': [];
  'set-active': [];
  'show-players': [];
}>();

const { t } = useI18n();

const portrait = computed(() => {
  const { img, id, name } = props.actor;
  const own = img && (props.ctx.imageUrl?.(img) ?? img);
  return own || heraldicPortraitDataUrl({ seed: id, name, size: 192 });
});

const canPickPortrait = computed(
  () => props.ctx.editable && props.ctx.openFilePicker !== undefined,
);

function pickPortrait(): void {
  if (!canPickPortrait.value) return;
  props.ctx.openFilePicker?.({
    accept: 'image',
    onPick: (img) => props.ctx.updateDocument({ img }),
  });
}

function showPortrait(): void {
  if (props.actor.img) {
    props.ctx.showImage?.({ src: props.actor.img, title: props.actor.name });
  }
}

function rename(ev: Event): void {
  const field = ev.target as HTMLInputElement;
  const name = field.value.trim();
  if (name && name !== props.actor.name) props.ctx.updateDocument({ name });
  else field.value = props.actor.name;
}
</script>

<template>
  <header class="pf2e-header head">
    <div class="portrait">
      <button
        type="button"
        class="image"
        :disabled="!canPickPortrait"
        :aria-label="canPickPortrait ? t('pf2e.character.changePortrait') : actor.name"
        :title="canPickPortrait ? t('pf2e.character.changePortrait') : undefined"
        data-testid="pf2e-party-portrait-btn"
        @click="pickPortrait"
      >
        <img :src="portrait" :alt="actor.name" />
      </button>
      <DuiIconButton
        v-if="ctx.showImage && actor.img"
        class="show"
        icon="image"
        size="sm"
        :label="t('pf2e.character.showPortrait')"
        @click="showPortrait"
      />
    </div>

    <div class="details">
      <div class="top-row">
        <input
          v-if="ctx.editable"
          class="name-input"
          type="text"
          :value="actor.name"
          :placeholder="t('pf2e.party.party')"
          :aria-label="t('pf2e.party.party')"
          data-testid="pf2e-party-name"
          @change="rename"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
        <h2 v-else class="pf2e-name-title name-title" data-testid="pf2e-party-name">
          {{ actor.name }}
        </h2>

        <span class="type-pill">
          {{ `${t('pf2e.party.party')} · ${derived.memberCount}` }}
        </span>

        <div class="pf2e-head-actions">
          <DuiIconButton
            v-if="ctx.isGm && ctx.showSheetToPlayers"
            icon="eye"
            size="sm"
            :label="t('pf2e.party.showPlayers')"
            data-testid="pf2e-party-show-players"
            @click="emit('show-players')"
          />
          <DuiIconButton
            v-if="ctx.isGm && ctx.spawnTokenOnScene"
            icon="user-plus"
            size="sm"
            :label="t('pf2e.common.spawn')"
            data-testid="pf2e-party-spawn-token"
            @click="ctx.spawnTokenOnScene()"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="user"
            size="sm"
            :label="t('pf2e.common.prototypeToken')"
            @click="ctx.openPrototypeTokenConfig()"
          />
          <DuiIconButton
            v-if="ctx.isGm"
            icon="key-round"
            size="sm"
            :label="t('pf2e.common.ownership')"
            @click="ctx.openOwnership()"
          />
        </div>
      </div>

      <div class="sub-row">
        <span class="meta-pill">
          {{ `${t('pf2e.party.avgLv')} ${derived.averageLevel}` }}
        </span>

        <span v-if="isActiveParty" class="active-pill" data-testid="pf2e-party-active-badge">
          <DuiIcon name="star" :size="12" />
          <span>{{ t('pf2e.party.activeBadge') }}</span>
        </span>
        <DuiButton
          v-else-if="ctx.isGm"
          variant="secondary"
          icon="star"
          size="sm"
          data-testid="pf2e-party-set-active"
          @click="emit('set-active')"
        >
          {{ t('pf2e.party.setActive') }}
        </DuiButton>

        <button
          v-if="ctx.isGm"
          type="button"
          class="visibility-btn"
          :class="{ restricted: playerRestricted }"
          data-testid="pf2e-party-visibility-toggle"
          @click="emit('toggle-visibility')"
        >
          <DuiIcon :name="playerRestricted ? 'eye-off' : 'eye'" :size="14" />
          <span>
            {{
              playerRestricted
                ? t('pf2e.party.visibilityRestricted')
                : t('pf2e.party.visibilityVisible')
            }}
          </span>
        </button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.head {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 12px;
}

.portrait {
  position: relative;
  flex: none;
  width: 72px;
  line-height: 0;
}

.image {
  width: 72px;
  height: 72px;
  padding: 0;
  overflow: hidden;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  cursor: pointer;
}

.image:disabled {
  cursor: default;
}

.image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.show {
  position: absolute;
  right: 2px;
  bottom: 2px;
  background: var(--dui-panel);
}

.details {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.top-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.name-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 2px 6px;
  border: 0;
  border-bottom: 1px solid var(--dui-border-brass);
  background: transparent;
  color: var(--dui-text);
  font-family: var(--dui-font-heading);
  font-size: 1.35rem;
  font-weight: 700;
}

.name-input:focus {
  outline: none;
  border-bottom-color: var(--dui-accent);
  background: var(--dui-sunken);
}

.name-title {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font-size: 1.35rem;
}

.type-pill {
  flex: none;
  padding: 2px 8px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-accent);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.sub-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.meta-pill {
  color: var(--dui-text-secondary);
  font-size: 0.78rem;
  font-weight: 600;
}

.active-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 1px solid var(--dui-accent);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-size: 0.72rem;
  font-weight: 700;
}

.visibility-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: auto;
  padding: 3px 9px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text-secondary);
  font: inherit;
  font-size: 0.76rem;
  font-weight: 600;
  cursor: pointer;
}

.visibility-btn:hover {
  border-color: var(--dui-accent);
  color: var(--dui-text);
}

.visibility-btn.restricted {
  border-color: var(--dui-warning);
  background: var(--dui-warning-soft);
  color: var(--dui-warning);
}
</style>
