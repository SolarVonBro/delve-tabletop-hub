import { describe, expect, it } from 'vitest';
import { createDocument } from '../../documents/index.js';
import { ChatController, plainChatText } from '../chat/index.js';
import { enrichJournalHtml } from '../journals/index.js';
import {
  fillFormulaData,
  hiddenCheckParams,
  hideCheckDcs,
  mapTextLinks,
  parseLinkParams,
  splitCheckParams,
  splitFlavor,
} from './textLinks.js';

describe('links in texts', () => {
  it('reads named parts, flags and the first part without a name', () => {
    expect(parseLinkParams('will|dc:20|basic|options:area-effect,x:y')).toEqual({
      value: 'will',
      dc: '20',
      basic: 'true',
      options: 'area-effect,x:y',
    });
    expect(splitCheckParams(parseLinkParams('type:arcana,religion|dc:20|adjustment:0,-2'))).toEqual(
      [
        { type: 'arcana', dc: '20' },
        { type: 'religion', dc: '20', adjustment: '-2' },
      ],
    );
    expect(splitFlavor('1d4 #rounds')).toEqual({ formula: '1d4', flavor: 'rounds' });
  });

  it('writes links anew and leaves what nobody knows', () => {
    const text =
      'A @Check[will|dc:20]{Fear} b @Damage[(@actor.level)d6[fire]] c [[/gmr 1d4+@x #rounds]]{hours}';
    expect(mapTextLinks(text, {})).toBe(text);
    expect(
      mapTextLinks(text, {
        check: ({ dc: _dc, ...rest }) => ({ ...rest, dc: '22' }),
        damage: () => ({ label: '5d6 fire', name: 'Breath' }),
        roll: () => '1d4+3',
      }),
    ).toBe(
      'A @Check[type:will|dc:22]{Fear} b @Damage[(@actor.level)d6[fire]|name:Breath]{5d6 fire} c [[/gmr 1d4+3 #rounds]]{hours}',
    );
  });

  it('keeps checks to choose from together', () => {
    const settle = (text: string) => mapTextLinks(text, { check: (params) => params });
    const once = settle('@Check[type:arcana,nature|dc:18]');
    expect(once).toBe(
      '<span class="delve-check-group">@Check[dc:18|type:arcana]<br>@Check[dc:18|type:nature]</span>',
    );
    expect(settle(once)).toBe(once);
    const { html } = enrichJournalHtml(once, { isGm: true, repostLabel: 'To chat' });
    expect(html.match(/delve-check-group/g)).toHaveLength(1);
    expect(html.match(/delve-repost/g)).toHaveLength(2);
  });

  it('takes the DCs from a text and finds them again by the number of the link', () => {
    const text =
      '@Check[will|dc:20] @Check[type:arcana,nature|dc:18|adjustment:0,2] @Check[reflex|dc:15|showdc:all]';
    const seen = hideCheckDcs(text, (visibility) => visibility === 'all');
    expect(seen).not.toMatch(/dc:20|dc:18/);
    expect(seen).toContain('@Check[reflex|dc:15|showdc:all]');
    const links = [...seen.matchAll(/@Check\[([^\]]+)\]/g)].flatMap((m) =>
      splitCheckParams(parseLinkParams(m[1]!)),
    );
    expect(hiddenCheckParams(text, links[0]!)).toMatchObject({ type: 'will', dc: '20' });
    expect(hiddenCheckParams(text, links[2]!)).toMatchObject({
      type: 'nature',
      dc: '18',
      adjustment: '2',
    });
    expect(hiddenCheckParams(text, { type: 'thievery', dc: '#0' })).toBeNull();
    expect(hiddenCheckParams(text, { type: 'will', dc: '20' })).toBeNull();
  });

  it('does not pick the first variant of a legacy check with the same type and DC', () => {
    const text =
      '@Check[type:will,will|dc:20|adjustment:-2,3]{A} ' +
      '@Check[type:will|dc:20|traits:emotion|basic:true|showdc:gm]{B}';
    expect(hiddenCheckParams(text, { type: 'will', dc: '#0', adjustment: '-2' })).toMatchObject({
      type: 'will',
      dc: '20',
      adjustment: '-2',
    });
    expect(hiddenCheckParams(text, { type: 'will', dc: '#0', adjustment: '3' })).toMatchObject({
      type: 'will',
      dc: '20',
      adjustment: '3',
    });
    // Both variants match when the link does not say which adjustment it had.
    expect(hiddenCheckParams(text, { type: 'will', dc: '#0' })).toBeNull();
    expect(
      hiddenCheckParams(text, {
        type: 'will',
        dc: '#1',
        traits: 'emotion',
        basic: 'true',
        showdc: 'gm',
      }),
    ).toMatchObject({
      type: 'will',
      dc: '20',
      traits: 'emotion',
      basic: 'true',
      showdc: 'gm',
    });
    expect(
      hiddenCheckParams(text, {
        type: 'will',
        dc: '#1',
        traits: 'visual',
        basic: 'true',
        showdc: 'gm',
      }),
    ).toBeNull();
  });

  it('what a button carries is not read as another link', () => {
    const { html } = enrichJournalHtml(
      '@Damage[(@actor.level)d6[fire]] [[/act seek]] @Check[will|dc:20]',
      {
        isGm: true,
        repostLabel: 'To chat',
        damageLink: () => ({ label: '3d6 fire' }),
      },
    );
    expect(html.match(/<button/g)).toHaveLength(5);
    expect(html).not.toContain('delve-mention');
    expect(html).toContain('data-text="&#64;Check&#91;');
  });

  it('a request stands in the chat, not over the token; words do both', () => {
    const chat = new ChatController();
    const bubbles: string[] = [];
    chat.onBubble(({ text }) => bubbles.push(text));
    const say = (content: string) =>
      chat.appendMessage(
        createDocument('ChatMessage', {
          author: 'gm',
          content,
          style: 'ic',
          speaker: { scene: 's', actor: 'a', token: 't', alias: 'Wolf' },
        }),
      );
    say('<p>@Check[will|dc:20]</p>');
    say('Roll @Check[will|dc:20]{your Will}');
    expect(bubbles).toEqual(['Roll your Will']);
    expect(
      plainChatText({ content: '@Check[type:will|dc:20] @Damage[2d6[fire]]', rolls: [] }),
    ).toBe('will 2d6[fire]');
  });

  it('fills formulas with numbers; what is unknown is worth 0', () => {
    const data = { actor: { level: 5, mod: -1, die: 'd8' } };
    expect(fillFormulaData('(@actor.level)@actor.die + @actor.mod + @actor.none', data)).toBe(
      '(5)d8 + (-1) + 0',
    );
    expect(fillFormulaData('1d20 + @constructor.name', data)).toBe('1d20 + 0');
    expect(fillFormulaData('1d20 + @a.b', null)).toBe('1d20 + 0');
  });
});
