import { enrichJournalHtml } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { compendiumHtmlToText } from '../compendium/index.js';
import { createPf2eActor } from '../index.js';
import { pf2eActionLink } from './actionLinks.js';
import { PF2E_TOKEN_HUD_PROVIDER } from './pf2eHudProvider.js';

const hero = createPf2eActor('character', 'Ronan', {});
const run = (id: string) => PF2E_TOKEN_HUD_PROVIDER.onHudAction!(hero, id, 'en');

describe('links to actions in rules texts', () => {
  it('names the action and shows the DC only to the GM', () => {
    const params = { dc: '20', statistic: 'athletics' };
    expect(pf2eActionLink('escape', params, 'en', true)).toMatchObject({
      label: 'Escape',
      details: 'DC 20, Athletics',
      glyph: '1',
    });
    expect(pf2eActionLink('escape', params, 'en', false)?.details).toBe('Athletics');
    expect(pf2eActionLink('escape', { ...params, 'show-dc': 'none' }, 'en', true)?.details).toBe(
      'Athletics',
    );
    expect(pf2eActionLink('trip', { dc: 'will' }, 'ru', true)?.details).toBe('против: Воли');
    expect(pf2eActionLink('create-a-diversion', { variant: 'gesture' }, 'en', true)?.label).toBe(
      'Create a Diversion - Gesture',
    );
    expect(pf2eActionLink('dance-all-night', {}, 'en', true)).toBeNull();
  });

  it('rolls the action with the statistic and DC of the link', () => {
    expect(run('act-link:grapple')?.rollRequest).toMatchObject({
      label: 'Grapple (Athletics)',
      check: { action: 'grapple', statistic: 'athletics' },
    });
    expect(run('act-link:escape?dc=22')?.rollRequest).toMatchObject({
      dc: 22,
      check: { action: 'escape' },
    });
    expect(run('act-link:grapple?skill=acrobatics&dc=18')?.rollRequest).toMatchObject({
      dc: 18,
      check: { action: 'grapple', statistic: 'acrobatics' },
    });
    expect(run('act-link:recall-knowledge?skill=religion')?.rollRequest?.check?.statistic).toBe(
      'religion',
    );
    expect(
      run('act-link:create-a-diversion?variant=gesture')?.rollRequest?.check,
    ).toMatchObject({ variant: 'gesture' });
  });

  it('turns the link into a button and never into a dice formula', () => {
    const { html, tokens } = enrichJournalHtml('<p>[[/act grapple dc=20]] or [[/r 1d6]]</p>', {
      isGm: true,
      actionLink: (slug, params, isGm) => pf2eActionLink(slug, params, 'en', isGm),
    });
    expect(tokens.map((x) => [x.kind, x.label])).toEqual([
      ['action', 'Grapple (DC 20)'],
      ['inlineRoll', '1d6'],
    ]);
    expect(html).toContain('data-action="grapple" data-params="dc=20"');
    expect(enrichJournalHtml('[[/act tumble-through]]').tokens[0]?.label).toBe('Tumble through');
    expect(enrichJournalHtml('[[/act leap]]{Hop}').tokens[0]?.label).toBe('Hop');
  });

  it('reads as the name of the action in plain text', () => {
    expect(compendiumHtmlToText('<p>You [[/act grapple]] it.</p>')).toBe('You Grapple it.');
    expect(compendiumHtmlToText('<p>Вы [[/act trip dc=15]] цель.</p>')).toMatch(/^Вы \S.* цель\.$/);
  });
});
