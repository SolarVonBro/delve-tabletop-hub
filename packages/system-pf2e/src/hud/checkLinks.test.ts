import {
  enrichJournalHtml,
  hiddenCheckParams,
  hideCheckDcs,
  parseLinkParams,
  splitCheckParams,
} from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { concernsTarget, resolveCheck } from '../actions/index.js';
import { preparePf2eActor } from '../actors/index.js';
import { plainDegree } from '../checks/degree.js';
import { createPf2eActor } from '../index.js';
import { dcOfLink, pf2eCheckLink } from './checkLinks.js';
import { PF2E_TOKEN_HUD_PROVIDER } from './pf2eHudProvider.js';
import { getStatistic } from './stats.js';

const hero = createPf2eActor('character', 'Ronan', {});
const run = (query: string, actor = hero) =>
  PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, `check-link:${query}`, 'en');

describe('links to checks in rules texts', () => {
  it('names the statistic in the language of the viewer', () => {
    const gm = { isGm: true };
    expect(pf2eCheckLink({ value: 'athletics', dc: '15' }, 'ru', gm)?.label).toBe(
      'Атлетика, КС 15',
    );
    expect(pf2eCheckLink({ value: 'reflex', basic: 'true', dc: '20' }, 'en', gm)?.label).toBe(
      'DC 20 Basic Reflex',
    );
    expect(pf2eCheckLink({ value: 'flat', dc: '11' }, 'ru', gm)?.label).toBe(
      'Чистая проверка, КС 11',
    );
    expect(pf2eCheckLink({ value: 'warfare-lore' }, 'en', gm)?.label).toBe('Warfare Lore');
  });

  it('keeps the DC of the GM from the players', () => {
    const link = (params: Record<string, string>, viewer = {}) =>
      pf2eCheckLink({ value: 'will', dc: '20', ...params }, 'en', { isGm: false, ...viewer });
    expect(link({})).toMatchObject({ label: 'Will', dcHidden: true });
    expect(link({}, { knowsDc: true })?.label).toBe('DC 20 Will');
    expect(link({}, { getSetting: (key: string) => key === 'metagameShowDcs' })?.label).toBe(
      'DC 20 Will',
    );
    expect(link({ showdc: 'all' })?.label).toBe('DC 20 Will');
    expect(link({ showdc: 'gm' }, { knowsDc: true })?.dcHidden).toBe(true);
  });

  it('rolls with the modifiers of the creature', () => {
    const will = getStatistic(preparePf2eActor(hero), 'will', 'en')!;
    const roll = run('value=will&dc=20&adjustment=-2&dc-hidden=true')?.rollRequest;
    expect(roll).toMatchObject({ kind: 'save', dc: 18, dcHidden: true });
    expect(roll?.modifiers?.reduce((sum, m) => sum + m.modifier, 0)).toBe(will.mod);
    expect(run('value=flat&dc=11')?.rollRequest).toMatchObject({ formula: '1d20', dc: 11 });
    expect(run('value=unknown-thing')).toMatchObject({ refused: true });
  });

  it('takes the DC from the defense of the target', () => {
    const check = run('value=athletics&against=reflex')?.rollRequest?.check;
    expect(check && concernsTarget(check)).toBe(true);
    const reflex = getStatistic(preparePf2eActor(hero), 'reflex', 'en')!;
    const resolved = resolveCheck({
      check: check!,
      token: null,
      actor: hero,
      targetToken: null,
      targetActor: hero,
      targetHasPlayerOwner: true,
    } as Parameters<typeof resolveCheck>[0]);
    expect(resolved).toMatchObject({ dc: 10 + reflex.mod, dcHidden: false });
  });

  it('makes a button of every statistic of one link', () => {
    const { html } = enrichJournalHtml('@Check[type:arcana,religion|dc:20|adjustment:0,-2]', {
      checkLink: (params) => pf2eCheckLink(params, 'en', { isGm: false }),
    });
    expect(html.match(/delve-check-btn/g)).toHaveLength(2);
    expect(html).toContain('>Religion</button>');
    expect(html).toContain('data-dc-hidden="true"');
  });

  it('never serializes a hidden DC into a passive preview DOM or its attributes', () => {
    const player = { isGm: false, mayAct: false };
    const hidden = enrichJournalHtml('@Check[type:will|dc:43|showdc:gm]{Will}', {
      isGm: false,
      passive: true,
      repostLabel: 'Repost',
      checkLink: (params) => pf2eCheckLink(params, 'en', player),
    });
    expect(hidden.html).not.toContain('43');
    expect(hidden.html).not.toMatch(/(?:^|[|"])dc:/);
    expect(hidden.html).toContain('data-dc-hidden="true"');
    expect(hidden.html).toContain('delve-repost');
    expect(hidden.tokens[0]?.payload).toEqual(
      expect.not.objectContaining({ dc: expect.anything() }),
    );
    for (const attr of ['data-check', 'data-label', 'data-text', 'title', 'aria-label']) {
      expect(hidden.html, attr).not.toMatch(new RegExp(`${attr}="[^"]*43`));
    }

    const defaultHidden = enrichJournalHtml('@Check[type:reflex|dc:37]', {
      isGm: false,
      passive: true,
      checkLink: (params) => pf2eCheckLink(params, 'en', player),
    });
    expect(defaultHidden.html).not.toContain('37');
    expect(defaultHidden.html).not.toMatch(/(?:^|[|"])dc:/);
  });

  it('shows the DC to the GM, the owner and public showdc:all checks', () => {
    const asOwner = enrichJournalHtml('@Check[type:will|dc:43|showdc:owner]', {
      isGm: false,
      passive: true,
      checkLink: (params) => pf2eCheckLink(params, 'en', { isGm: false, mayAct: true }),
    });
    expect(asOwner.html).toContain('dc:43');
    expect(asOwner.html).toContain('DC 43 Will');

    const ownerViewer = { isGm: false, knowsDc: true, mayAct: false };
    expect(
      pf2eCheckLink({ type: 'will', dc: '43', showdc: 'owner' }, 'en', ownerViewer),
    ).toMatchObject({ dcHidden: true, label: 'Will' });

    const gm = enrichJournalHtml('@Check[type:will|dc:43|showdc:gm]', {
      isGm: true,
      passive: true,
      checkLink: (params) => pf2eCheckLink(params, 'en', { isGm: true }),
    });
    expect(gm.html).toContain('dc:43');
    expect(gm.html).toContain('DC 43 Will');

    const publicDc = enrichJournalHtml('@Check[type:will|dc:43|showdc:all]', {
      isGm: false,
      passive: true,
      checkLink: (params) => pf2eCheckLink(params, 'en', { isGm: false }),
    });
    expect(publicDc.html).toContain('dc:43');
    expect(publicDc.html).toContain('DC 43 Will');
  });

  it('shows a journal reference as hidden and settles the host-restored original at full DC', () => {
    const viewer = { isGm: false, mayAct: false };
    const hidden = pf2eCheckLink({ type: 'will', dc: '#j:REF123', showdc: 'gm' }, 'en', viewer);
    expect(hidden).toMatchObject({ label: 'Will', dcHidden: true });
    expect(hidden?.params?.['dc']).toBe('#j:REF123');
    const restored = pf2eCheckLink(
      { type: 'will', dc: '43', adjustment: '-2', showdc: 'gm' },
      'en',
      { isGm: true },
    );
    expect(restored?.params).toMatchObject({ dc: '41', immutable: 'true', showdc: 'gm' });
  });

  it('resolves an active hidden check against its real DC with unchanged math', () => {
    const roll = run('value=will&dc=43&adjustment=-2&showdc=gm&dc-hidden=true')?.rollRequest;
    expect(roll).toMatchObject({ kind: 'save', dc: 41, dcHidden: true });
    expect(plainDegree(45, roll!.dc!, undefined)).toBe(2);
    expect(plainDegree(33, roll!.dc!, undefined)).toBe(1);

    const original = '@Check[type:will|dc:43|showdc:gm]';
    const sent = hideCheckDcs(original, () => false);
    expect(sent).not.toContain('43');
    const params = splitCheckParams(parseLinkParams(/@Check\[([^\]]+)\]/.exec(sent)![1]!))[0]!;
    expect(params['dc']).toBe('#0');
    const resolved = hiddenCheckParams(original, params);
    expect(resolved).toMatchObject({ type: 'will', dc: '43' });
    const active = run(new URLSearchParams({ ...params, ...resolved }).toString())?.rollRequest;
    expect(active).toMatchObject({ dc: 43, dcHidden: true });
  });

  it('keeps an unresolved DC formula and resolves it when the creature of the text is known', () => {
    const caster = preparePf2eActor(
      createPf2eActor('character', 'Caster', { details: { level: 7 } }),
    );
    const viewer = { isGm: true, source: { actor: caster, item: null } };
    const resolved = pf2eCheckLink({ type: 'will', dc: 'resolve(@actor.level + 5)' }, 'en', viewer);
    expect(resolved).toMatchObject({
      label: 'DC 12 Will',
      params: { dc: '12', immutable: 'true' },
    });

    const missing = pf2eCheckLink({ type: 'will', dc: 'resolve(@actor.level + 5)' }, 'en', {
      isGm: true,
    });
    expect(missing?.label).toBe('Will');
    expect(missing?.params?.['dc']).toBe('resolve(@actor.level + 5)');
    expect(
      dcOfLink(
        {
          actor: caster,
          item: null,
          params: { value: 'will', dc: 'resolve(@actor.level + 5)' },
        },
        caster,
        null,
        'en',
      ),
    ).toBe(12);

    const selfLevel = pf2eCheckLink({ type: 'will', dc: '@self.level' }, 'en', viewer);
    expect(selfLevel?.params?.['dc']).toBe('@self.level');
    expect(selfLevel?.label).toBe('Will');
    expect(
      dcOfLink(
        { actor: null, item: null, params: { type: 'will', dc: '@self.level' } },
        caster,
        null,
        'en',
      ),
    ).toBeGreaterThan(0);

    const selfDc = pf2eCheckLink({ type: 'performance', dc: '@self.dc' }, 'en', viewer);
    expect(selfDc?.label).toBe('Performance');
    expect(selfDc?.params?.['dc']).toBe('@self.dc');
  });

  it('a secret check is blind for players, unless the world shows such rolls', () => {
    const mode = (viewer: { isGm: boolean; getSetting?: (key: string) => unknown }) =>
      PF2E_TOKEN_HUD_PROVIDER.onHudAction!(
        hero,
        'check-link:type=athletics&traits=secret',
        'en',
        viewer,
      )?.rollRequest?.rollMode;
    expect(mode({ isGm: false })).toBe('blindroll');
    expect(mode({ isGm: true })).toBe('gmroll');
    expect(
      mode({ isGm: false, getSetting: (key) => key === 'metagameSecretChecks' }),
    ).toBeUndefined();
  });
});
