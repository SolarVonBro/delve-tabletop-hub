import { describe, expect, it } from 'vitest';
import { OWNERSHIP_LEVELS, USER_ROLES, createDocument } from '../../documents/index.js';
import {
  filterDocumentForUser,
  mayRenderVisibility,
  stripSecretHtml,
  type AclUser,
} from '../../acl/index.js';
import { enrichJournalHtml } from './journalController.js';
import { CHECK_TAG, hiddenCheckParams, parseLinkParams, splitCheckParams } from '../links/textLinks.js';

const GM: AclUser = { id: 'u-gm', role: USER_ROLES.GM };
const OWNER: AclUser = { id: 'u-owner', role: USER_ROLES.PLAYER };
const PLAYER: AclUser = { id: 'u-player', role: USER_ROLES.PLAYER };

const VISIBILITY_HTML = [
  '<p>Public intro</p>',
  '<p data-visibility="all">Visible to all</p>',
  '<p data-visibility="gm">Only the GM knows</p>',
  '<p data-visibility="owner">Only the owner knows</p>',
  '<p data-visibility="none">Nobody should see</p>',
  '<div data-visibility="gm"><p>Nested GM <span data-visibility="all">even all</span></p><div>deep</div></div>',
  '<div data-visibility="owner"><p data-visibility="owner">Nested owner</p><span data-visibility="gm">gm child</span></div>',
  '<p data-visibility="unknown">Unknown value</p>',
  '<section class="secret">Legacy secret</section>',
  '<div data-secret="true"><span>Data secret</span></div>',
  '<aside class="gm-only">GM only</aside>',
].join('');

function expectVisibility(viewer: { isGm: boolean; viewerIsOwner?: boolean }, expected: string[]) {
  const visible = stripSecretHtml(VISIBILITY_HTML, viewer);
  for (const word of expected) expect(visible).toContain(word);
  for (const word of [
    'Only the GM knows',
    'Only the owner knows',
    'Nobody should see',
    'Nested GM',
    'even all',
    'deep',
    'Nested owner',
    'gm child',
    'Unknown value',
    'Legacy secret',
    'Data secret',
    'GM only',
  ]) {
    if (!expected.includes(word)) expect(visible, word).not.toContain(word);
  }
}

describe('data-visibility filtering (D1)', () => {
  it('applies the PF2e/Delve visibility rules', () => {
    expect(mayRenderVisibility('gm', { isGm: true })).toBe(true);
    expect(mayRenderVisibility('gm', { isGm: false, viewerIsOwner: true })).toBe(false);
    expect(mayRenderVisibility('owner', { isGm: true })).toBe(true);
    expect(mayRenderVisibility('owner', { isGm: false, viewerIsOwner: true })).toBe(true);
    expect(mayRenderVisibility('owner', { isGm: false })).toBe(false);
    expect(mayRenderVisibility('all', { isGm: false })).toBe(true);
    expect(mayRenderVisibility('none', { isGm: true, viewerIsOwner: true })).toBe(false);
    expect(mayRenderVisibility(' GM ', { isGm: true })).toBe(true);
    expect(mayRenderVisibility('unexpected', { isGm: true, viewerIsOwner: true })).toBe(false);
  });

  it('filters fragments for GM, owner, player and missing viewer context', () => {
    expectVisibility({ isGm: true }, [
      'Public intro',
      'Visible to all',
      'Only the GM knows',
      'Nested GM',
      'even all',
      'deep',
      'Only the owner knows',
      'Nested owner',
      'gm child',
      'Legacy secret',
      'Data secret',
      'GM only',
    ]);
    expectVisibility({ isGm: false, viewerIsOwner: true }, [
      'Public intro',
      'Visible to all',
      'Only the owner knows',
      'Nested owner',
    ]);
    expectVisibility({ isGm: false }, ['Public intro', 'Visible to all']);
    // No confirmed ownership: an OBSERVER/preview context never grants owner content.
    expectVisibility({ isGm: false, viewerIsOwner: false }, ['Public intro', 'Visible to all']);
    expect(stripSecretHtml('<p data-visibility="owner">owner</p>')).toBe('');
  });

  it('removes nested/intersecting restrictions together with the element, without display:none', () => {
    const player = stripSecretHtml(
      '<div data-visibility="all"><p>Keep <span data-visibility="gm">drop</span> text</p></div>' +
        '<div data-visibility="gm"><span data-visibility="all">hidden parent wins</span></div>' +
        '<img data-visibility="gm" src="x"><p>After void</p>',
      { isGm: false },
    );
    expect(player).toContain('Keep');
    expect(player).toContain('text');
    expect(player).toContain('After void');
    expect(player).not.toContain('drop');
    expect(player).not.toContain('hidden parent wins');
    expect(player).not.toContain('src="x"');
    expect(player).not.toContain('display:none');
  });

  it('keeps public text and legacy secret handling unchanged', () => {
    const original =
      '<p>Open text</p><section class="secret"><strong>Hidden</strong></section>' +
      '<div data-visibility="gm">GM</div>';
    const snapshot = original;
    const player = stripSecretHtml(original);
    expect(player).toBe('<p>Open text</p>');
    expect(original).toBe(snapshot);
    const gm = stripSecretHtml(original, { isGm: true });
    expect(gm).toContain('Open text');
    expect(gm).toContain('Hidden');
    expect(gm).toContain('GM');
  });

  it('filters data-visibility before enriching interactive tags', () => {
    const raw =
      '<p>Public @UUID[Item.fire]{Fireball}</p>' +
      '<p data-visibility="gm">Secret @UUID[Item.trap]{Trap} @Check[will|dc:31] @Damage[2d6[fire]]</p>' +
      '<p data-visibility="owner">Owner @UUID[Item.owner]{Owner link}</p>';
    const player = enrichJournalHtml(raw, { isGm: false, viewerIsOwner: false });
    expect(player.html).toContain('Fireball');
    expect(player.html).not.toContain('Trap');
    expect(player.html).not.toContain('Owner link');
    expect(player.html).not.toContain('data-check');
    expect(player.html).not.toContain('data-damage');
    const owner = enrichJournalHtml(raw, { isGm: false, viewerIsOwner: true });
    expect(owner.html).toContain('Owner link');
    expect(owner.html).not.toContain('Trap');
    const gm = enrichJournalHtml(raw, { isGm: true });
    expect(gm.html).toContain('Trap');
    expect(gm.html).toContain('Owner link');
  });

  it('strips restricted HTML from world documents in the host ACL without mutating the master copy', () => {
    const actor = createDocument('Actor', {
      name: 'Keeper',
      type: 'npc',
      ownership: {
        default: OWNERSHIP_LEVELS.OBSERVER,
        users: {
          [OWNER.id]: OWNERSHIP_LEVELS.OWNER,
          [PLAYER.id]: OWNERSHIP_LEVELS.OBSERVER,
        },
      },
      system: {
        details: {
          publicNotes:
            '<p>Public</p><p data-visibility="owner">For owner</p><p data-visibility="gm">GM trap</p>' +
            '<p data-visibility="none">None</p>',
        },
      },
      items: [
        createDocument('Item', {
          name: 'Action',
          type: 'action',
          system: {
            description:
              '<p data-visibility="gm">GM action</p><p data-visibility="owner">Owner action</p><p>All</p>',
          },
        }),
      ],
    });
    const original = JSON.stringify(actor);

    const forOwner = filterDocumentForUser('Actor', actor, OWNER)!;
    expect(forOwner.system.details.publicNotes).toContain('Public');
    expect(forOwner.system.details.publicNotes).toContain('For owner');
    expect(forOwner.system.details.publicNotes).not.toContain('GM trap');
    expect(forOwner.system.details.publicNotes).not.toContain('None');
    expect(forOwner.items[0]?.system.description).toContain('Owner action');
    expect(forOwner.items[0]?.system.description).not.toContain('GM action');

    const forObserver = filterDocumentForUser('Actor', actor, PLAYER)!;
    expect(forObserver.system.details.publicNotes).toContain('Public');
    expect(forObserver.system.details.publicNotes).not.toContain('For owner');
    expect(forObserver.system.details.publicNotes).not.toContain('GM trap');
    expect(forObserver.items[0]?.system.description).toContain('All');
    expect(forObserver.items[0]?.system.description).not.toContain('Owner action');

    const forGm = filterDocumentForUser('Actor', actor, GM)!;
    expect(forGm.system.details.publicNotes).toContain('GM trap');
    expect(JSON.stringify(actor)).toBe(original);
  });

  it('strips restricted HTML from world items and journal pages according to ownership', () => {
    const item = createDocument('Item', {
      name: 'Trap',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: { [OWNER.id]: OWNERSHIP_LEVELS.OWNER } },
      system: {
        description:
          '<p>All</p><p data-visibility="owner">Owner</p><p data-visibility="gm">GM</p><p data-visibility="none">None</p>',
      },
    });
    const originalItem = JSON.stringify(item);
    const itemOwner = filterDocumentForUser('Item', item, OWNER)!;
    expect(itemOwner.system.description).toContain('Owner');
    expect(itemOwner.system.description).not.toContain('GM');
    const itemObserver = filterDocumentForUser('Item', item, PLAYER)!;
    expect(itemObserver.system.description).toContain('All');
    expect(itemObserver.system.description).not.toContain('Owner');
    expect(JSON.stringify(item)).toBe(originalItem);

    const journal = createDocument('JournalEntry', {
      name: 'Notes',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: { [OWNER.id]: OWNERSHIP_LEVELS.OWNER } },
      pages: [
        createDocument('JournalPage', {
          type: 'text',
          name: 'Page',
          content:
            '<p>All</p><p data-visibility="owner">Owner</p><p data-visibility="gm">GM</p>' +
            '<section class="secret">Secret</section>',
        }),
      ],
    });
    const originalJournal = JSON.stringify(journal);
    const pageOwner = filterDocumentForUser('JournalEntry', journal, OWNER)!.pages[0];
    expect(pageOwner?.type === 'text' ? pageOwner.content : '').toContain('Owner');
    expect(pageOwner?.type === 'text' ? pageOwner.content : '').not.toContain('GM');
    const pageObserver = filterDocumentForUser('JournalEntry', journal, PLAYER)!.pages[0];
    expect(pageObserver?.type === 'text' ? pageObserver.content : '').toContain('All');
    expect(pageObserver?.type === 'text' ? pageObserver.content : '').not.toContain('Owner');
    expect(pageObserver?.type === 'text' ? pageObserver.content : '').not.toContain('Secret');
    expect(JSON.stringify(journal)).toBe(originalJournal);
  });

  it('keeps chat hidden-DC indexes resolvable on the host while removing restricted HTML', () => {
    const original =
      '<p data-visibility="gm">GM only @UUID[Item.secret]{Secret}</p>' +
      '<section class="secret">@Check[type:will|dc:10|showdc:gm]</section>' +
      '<p>Public @Check[type:will|dc:43|showdc:gm]</p>';
    const message = createDocument('ChatMessage', {
      author: GM.id,
      content: original,
      speaker: { scene: null, actor: null, token: null, alias: 'GM' },
    });
    const seen = filterDocumentForUser('ChatMessage', message, PLAYER)!;
    expect(seen.content).not.toContain('GM only');
    expect(seen.content).not.toContain('Secret');
    expect(seen.content).not.toContain('dc:43');
    expect(seen.content).not.toContain('dc:10');
    const checks = [...seen.content.matchAll(CHECK_TAG)].flatMap((m) =>
      splitCheckParams(parseLinkParams(m[1]!)),
    );
    expect(checks).toHaveLength(1);
    expect(checks[0]?.['dc']).toBe('#1');
    expect(hiddenCheckParams(original, checks[0]!)).toMatchObject({ type: 'will', dc: '43' });

    const gmSeen = filterDocumentForUser('ChatMessage', message, GM)!;
    expect(gmSeen.content).toBe(original);
  });
});
