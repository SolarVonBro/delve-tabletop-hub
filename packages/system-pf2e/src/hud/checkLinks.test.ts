import { enrichJournalHtml } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { concernsTarget, resolveCheck } from '../actions/index.js';
import { preparePf2eActor } from '../actors/index.js';
import { createPf2eActor } from '../index.js';
import { pf2eCheckLink } from './checkLinks.js';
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
