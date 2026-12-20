<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue';
import type { WorldDocument } from '@delve/shared';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiDivider,
  DuiEmptyState,
  DuiIcon,
  DuiTextField,
  pushToast,
  useI18n,
} from '@delve/ui';
import type { DelveAccountService } from '../../state/delveAccount';
import type { WorldRepository } from '../../state/worldRepository';

const props = defineProps<{
  delve: DelveAccountService;
  repo: WorldRepository;
}>();

const { t } = useI18n();

const email = ref('');
const password = ref('');
const connectionKey = ref('');
const localWorlds = shallowRef<WorldDocument[]>([]);

onMounted(async () => {
  props.delve.preloadGoogle();
  localWorlds.value = await props.repo.listWorlds();
});

function localWorldFor(delveWorldId: string): WorldDocument | undefined {
  return localWorlds.value.find((w) => w.delveWorldId === delveWorldId);
}

async function handleEmailSignIn(): Promise<void> {
  if (!email.value.trim() || !password.value) return;
  await props.delve.signInWithEmail(email.value.trim(), password.value);
  if (!props.delve.state.error) {
    password.value = '';
  }
}

async function handlePasswordReset(): Promise<void> {
  if (!email.value.trim()) return;
  await props.delve.sendPasswordReset(email.value.trim());
  if (!props.delve.state.error) {
    pushToast({ tone: 'info', title: t('app.account.resetPassword') });
  }
}

async function handleKeySignIn(): Promise<void> {
  if (!connectionKey.value.trim()) return;
  await props.delve.signInWithConnectionKey(connectionKey.value.trim());
  if (!props.delve.state.error) {
    connectionKey.value = '';
  }
}
</script>

<template>
  <section class="section">
    <header class="section-head">
      <h1 class="dui-title-lg section-title">{{ t('app.account.title') }}</h1>
      <p class="section-sub">{{ t('app.account.subtitle') }}</p>
    </header>

    <DuiEmptyState
      v-if="!delve.state.configured"
      icon="wifi-off"
      :title="t('app.account.notConfiguredTitle')"
      :description="t('app.account.notConfiguredBody')"
    />

    <template v-else-if="!delve.state.user">
      <div class="auth-grid">
        <div class="card">
          <h2 class="card-title">{{ t('app.account.signInHeading') }}</h2>
          <DuiButton
            variant="primary"
            icon="globe"
            block
            :loading="delve.state.busy"
            @click="delve.signInWithGoogle()"
          >
            {{ t('app.account.googleSignIn') }}
          </DuiButton>

          <DuiDivider />

          <form class="form" @submit.prevent="handleEmailSignIn">
            <DuiTextField
              v-model="email"
              type="email"
              :label="t('app.account.emailLabel')"
              autocomplete="email"
            />
            <DuiTextField
              v-model="password"
              type="password"
              :label="t('app.account.passwordLabel')"
              autocomplete="current-password"
            />
            <div class="form-actions">
              <DuiButton
                type="submit"
                variant="secondary"
                icon="log-in"
                :loading="delve.state.busy"
              >
                {{ t('app.account.signInEmail') }}
              </DuiButton>
              <DuiButton variant="ghost" size="sm" @click="handlePasswordReset">
                {{ t('app.account.resetPassword') }}
              </DuiButton>
            </div>
          </form>
        </div>

        <div class="card">
          <h2 class="card-title">{{ t('app.account.keyHeading') }}</h2>
          <form class="form" @submit.prevent="handleKeySignIn">
            <DuiTextField
              v-model="connectionKey"
              icon="key-round"
              :placeholder="t('app.account.keyPlaceholder')"
            />
            <DuiButton type="submit" variant="secondary" icon="link" :loading="delve.state.busy">
              {{ t('app.account.signInKey') }}
            </DuiButton>
          </form>
        </div>
      </div>

      <p v-if="delve.state.error" class="err" role="alert">{{ delve.state.error }}</p>
    </template>

    <template v-else>
      <div class="profile-card">
        <DuiAvatar
          :name="delve.state.user.displayName || delve.state.user.email || 'Delve'"
          :src="delve.state.user.photoUrl || undefined"
          size="lg"
        />
        <div class="profile-info">
          <span class="dui-caption">{{ t('app.account.signedInAs') }}</span>
          <strong class="profile-name">
            {{ delve.state.user.displayName || delve.state.user.email }}
          </strong>
          <span v-if="delve.state.user.email" class="dui-caption">{{
            delve.state.user.email
          }}</span>
        </div>
        <div class="profile-actions">
          <DuiButton
            variant="secondary"
            size="sm"
            icon="refresh-cw"
            :loading="delve.state.busy"
            @click="delve.refreshLists()"
          >
            {{ t('app.common.refresh') }}
          </DuiButton>
          <DuiButton variant="ghost" size="sm" icon="log-out" @click="delve.signOut()">
            {{ t('app.account.signOut') }}
          </DuiButton>
        </div>
      </div>

      <p v-if="delve.state.error" class="err" role="alert">{{ delve.state.error }}</p>

      <div class="lists-grid">
        <div class="card">
          <h3 class="card-title">
            <DuiIcon name="globe" :size="16" />
            <span>{{ t('app.account.worldsHeading') }}</span>
          </h3>
          <p v-if="delve.state.worlds.length === 0" class="muted">
            {{ t('app.account.emptyWorlds') }}
          </p>
          <ul v-else class="item-list">
            <li v-for="w in delve.state.worlds" :key="w.id" class="item-row">
              <div class="item-main">
                <strong>{{ w.name }}</strong>
                <span class="dui-caption">{{ t('app.account.roleLabel', { role: w.role }) }}</span>
              </div>
              <DuiBadge v-if="localWorldFor(w.id)" tone="success" size="sm" icon="link">
                {{ t('app.account.linkedLocally', { title: localWorldFor(w.id)!.title }) }}
              </DuiBadge>
            </li>
          </ul>
        </div>

        <div class="card">
          <h3 class="card-title">
            <DuiIcon name="swords" :size="16" />
            <span>{{ t('app.account.campaignsHeading') }}</span>
          </h3>
          <p v-if="delve.state.campaigns.length === 0" class="muted">
            {{ t('app.account.emptyCampaigns') }}
          </p>
          <ul v-else class="item-list">
            <li v-for="c in delve.state.campaigns" :key="c.id" class="item-row">
              <strong>{{ c.name }}</strong>
            </li>
          </ul>
        </div>

        <div class="card">
          <h3 class="card-title">
            <DuiIcon name="music" :size="16" />
            <span>{{ t('app.account.roomsHeading') }}</span>
          </h3>
          <p v-if="delve.state.rooms.length === 0" class="muted">
            {{ t('app.account.emptyRooms') }}
          </p>
          <ul v-else class="item-list">
            <li v-for="r in delve.state.rooms" :key="r.id" class="item-row">
              <strong>{{ r.name }}</strong>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.section {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-5);
  max-width: 58rem;
}

.section-title {
  margin: 0 0 var(--dui-space-1);
}

.section-sub {
  margin: 0;
  color: var(--dui-text-secondary);
}

.auth-grid,
.lists-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr));
  gap: var(--dui-space-4);
}

.card,
.profile-card {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  padding: var(--dui-space-5);
  border-radius: var(--dui-radius-lg);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
}

.profile-card {
  flex-direction: row;
  align-items: center;
  gap: var(--dui-space-4);
  flex-wrap: wrap;
}

.profile-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-right: auto;
}

.profile-name {
  font-size: var(--dui-text-lg);
}

.profile-actions {
  display: flex;
  gap: var(--dui-space-2);
}

.card-title {
  margin: 0;
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  font-size: var(--dui-text-md);
  font-weight: var(--dui-weight-semibold);
}

.form {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}

.form-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--dui-space-2);
}

.item-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
}

.item-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--dui-space-2);
  padding: var(--dui-space-2) var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}

.item-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.muted {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-muted);
}

.err {
  margin: 0;
  color: var(--dui-danger);
  font-size: var(--dui-text-sm);
}
</style>
