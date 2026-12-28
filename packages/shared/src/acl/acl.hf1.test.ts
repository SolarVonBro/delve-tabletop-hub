import { describe, expect, it } from 'vitest';
import { OWNERSHIP_LEVELS, USER_ROLES, createDocument } from '../documents/index.js';
import {
  filterCollectionForUser,
  filterDocumentForUser,
  stripSecretHtml,
  type AclUser,
} from './index.js';
import { enrichJournalHtml } from '../vtt/journals/journalController.js';
import { CHECK_TAG, hiddenCheckParams, parseLinkParams, splitCheckParams } from '../vtt/links/textLinks.js';

const GM: AclUser = { id: 'u-gm', role: USER_ROLES.GM };
const OWNER: AclUser = { id: 'u-owner', role: USER_ROLES.PLAYER };
const OBSERVER: AclUser = { id: 'u-observer', role: USER_ROLES.PLAYER };
const LIMITED: AclUser = { id: 'u-limited', role: USER_ROLES.PLAYER };
const PLAYER: AclUser = { id: 'u-player', role: USER_ROLES.PLAYER };

describe('stripSecretHtml byte preservation (7.6.2.HF1)', () => {
  it('returns strings without restricted markup byte-for-byte, including whitespace and pre/code', () => {
    const samples = [
      '',
      'plain text with secret word',
      '  leading and trailing spaces  ',
      '\n\n\tline one\r\nline two\n',
      '<p>Hello <strong>world</strong> <em>again</em></p>',
      '<p>  spaced <span>inline</span>  elements \n</p>\n',
      '<pre><code>\n  const value = 1;\n\tif (value < 2) {\n\t\treturn " a  b ";\n\t}\n</code></pre>\n',
      '<div class="note public"><p title="class=&quot;secret&quot;">kept</p></div>',
      '<div title="data-visibility=&#34;gm&#34;">public title</div>',
      '<div data-visibility-note="gm">public other attribute</div>',
      '<div data-secretive="true">public data attribute</div>',
      '<div class="not-secret secret-notes">public classes</div>',
      '<img src="x" alt="a > b"><br><hr>',
      '<!-- comment with <div class="secret"> -->public',
      '<p>Неразрывный текст —  ✓</p>',
    ];
    for (const sample of samples) {
      expect(stripSecretHtml(sample), sample).toBe(sample);
      expect(stripSecretHtml(sample, { isGm: true }), sample).toBe(sample);
      expect(stripSecretHtml(sample, { isGm: false, viewerIsOwner: true }), sample).toBe(sample);
    }
  });

  it('keeps whitespace and newlines around and inside open content when removing secret nodes', () => {
    const html =
      '  <p>Start <span data-visibility="gm">hidden</span> end</p>\n' +
      '<pre><code>  line 1\n\tline 2  </code></pre>\n' +
      '<div class="secret">\n  <p>GM only\n  </p>\n</div>' +
      '<p data-visibility="owner">owner</p>' +
      ' trailing  ';
    expect(stripSecretHtml(html, { isGm: false, viewerIsOwner: false })).toBe(
      '  <p>Start  end</p>\n' +
        '<pre><code>  line 1\n\tline 2  </code></pre>\n' +
        ' trailing  ',
    );
    expect(stripSecretHtml(html, { isGm: false, viewerIsOwner: true })).toBe(
      '  <p>Start  end</p>\n' +
        '<pre><code>  line 1\n\tline 2  </code></pre>\n' +
        '<p data-visibility="owner">owner</p> trailing  ',
    );
  });

  it('preserves non-markup fields byte-for-byte through ACL filtering', () => {
    const notes = '  First line\n  Second line  ';
    const description = '<pre><code>  a  b  \n</code></pre>';
    const actor = createDocument('Actor', {
      name: 'Keeper',
      type: 'npc',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      system: {
        details: {
          publicNotes: notes,
          blurb: '\n\tkeep me\t\n',
        },
      },
    });
    actor.system.description = description;
    const filtered = filterDocumentForUser('Actor', actor, OBSERVER)!;
    expect(filtered.system.details.publicNotes).toBe(notes);
    expect(filtered.system.details.blurb).toBe('\n\tkeep me\t\n');
    expect(filtered.system.description).toBe(description);
  });

  it('preserves open text whitespace in enrichJournalHtml', () => {
    const html = '  <p>Open <strong>text</strong>  </p>\n';
    expect(enrichJournalHtml(html, { isGm: false }).html).toBe(html);
  });
});

describe('stripSecretHtml HTML attribute parsing (7.6.2.HF1)', () => {
  it('does not treat attribute text inside other attribute values as real attributes', () => {
    const html =
      '<div title="data-visibility=gm">A</div>' +
      "<div title='class=\"secret\"'>B</div>" +
      '<div data-note="data-secret">C</div>' +
      '<div title="data-secret true">D</div>' +
      '<div data-visibility-alt="gm">E</div>';
    expect(stripSecretHtml(html, { isGm: false })).toBe(html);
  });

  it('recognises separate attributes with quotes, unquoted values and entities', () => {
    const html =
      '<div data-visibility=gm>U</div>' +
      "<div data-visibility='owner'>O</div>" +
      '<div data-visibility = "all">A</div>' +
      '<div DATA-VISIBILITY="NONE">N</div>' +
      '<div data-visibility="g&#109;">E</div>' +
      '<div data-secret>bare</div>' +
      '<div data-delve-secret="any">delve</div>' +
      '<p>after</p>';
    expect(stripSecretHtml(html, { isGm: false, viewerIsOwner: true })).toBe(
      "<div data-visibility='owner'>O</div>" +
        '<div data-visibility = "all">A</div><p>after</p>',
    );
    expect(stripSecretHtml(html, { isGm: true })).toBe(
      '<div data-visibility=gm>U</div>' +
        "<div data-visibility='owner'>O</div>" +
        '<div data-visibility = "all">A</div>' +
        '<div data-visibility="g&#109;">E</div>' +
        '<div data-secret>bare</div>' +
        '<div data-delve-secret="any">delve</div>' +
        '<p>after</p>',
    );
  });

  it('uses the first duplicate attribute like an HTML parser', () => {
    expect(
      stripSecretHtml('<div data-visibility="all" data-visibility="gm">shown</div>', {
        isGm: false,
      }),
    ).toBe('<div data-visibility="all" data-visibility="gm">shown</div>');
    expect(
      stripSecretHtml('<div data-visibility="gm" data-visibility="all">hidden</div><p>ok</p>', {
        isGm: false,
      }),
    ).toBe('<p>ok</p>');
  });

  it('matches only whole CSS class tokens', () => {
    const hidden =
      '<p class="secret">a</p>' +
      '<p class="box secret note">b</p>' +
      "<p class='gm-only'>c</p>" +
      '<p class=delve-secret>d</p>' +
      '<p class="SECRET">e</p>' +
      '<p class="&#115;ecret">f</p>';
    const publicHtml =
      '<p class="not-secret">a</p>' +
      '<p class="secret-note">b</p>' +
      '<p class="foo-gm-only">c</p>' +
      '<p class="delve-secrets">d</p>';
    expect(stripSecretHtml(hidden + publicHtml, { isGm: false })).toBe(publicHtml);
    expect(stripSecretHtml(hidden, { isGm: true })).toBe(hidden);
    expect(
      stripSecretHtml('<h2 class="secret">hidden heading</h2><a class="gm-only">hidden link</a><p>ok</p>', {
        isGm: false,
      }),
    ).toBe('<p>ok</p>');
  });

  it('does not trust raw-text containers to hide restricted markup (noscript)', () => {
    expect(
      stripSecretHtml('<noscript><div data-visibility="gm">hidden</div></noscript><p>ok</p>', {
        isGm: false,
      }),
    ).toBe('<noscript></noscript><p>ok</p>');
  });

  it('handles nested elements, quotes containing > and raw-text elements', () => {
    const html =
      '<div title="a > b" data-visibility="gm"><p>Hidden <span data-visibility="all">nested</span></p>' +
      '<div><div>deep</div></div>' +
      '<script>const x = "</div><p>not markup";</script>' +
      '</div><p class="public">Visible</p>';
    expect(stripSecretHtml(html, { isGm: false })).toBe('<p class="public">Visible</p>');

    const scriptInOpen =
      '<script>const tag = "<div data-visibility=\\"gm\\">";</script>' + '<p>Public</p>';
    expect(stripSecretHtml(scriptInOpen, { isGm: false })).toBe(scriptInOpen);
  });

  it('removes void elements without swallowing following content', () => {
    const html =
      '<img data-visibility="gm" src="x"><p>A</p>' +
      '<br class="secret"><p>B</p>' +
      '<input data-visibility="none" value="v"><p>C</p>' +
      '<hr data-secret="true"><p>D</p>';
    expect(stripSecretHtml(html, { isGm: false })).toBe(
      '<p>A</p><p>B</p><p>C</p><p>D</p>',
    );
  });

  it('fails closed on unclosed or damaged restricted markup', () => {
    expect(stripSecretHtml('<p>Open</p><div class="secret"><p>Hidden', { isGm: false })).toBe(
      '<p>Open</p>',
    );
    expect(
      stripSecretHtml('<div data-visibility="gm"><span>Hidden</div><p>after</p>', {
        isGm: false,
      }),
    ).toBe('<p>after</p>');
    expect(
      stripSecretHtml('<div data-visibility="unknown"><p>Hidden</p></div><p>after</p>', {
        isGm: false,
      }),
    ).toBe('<p>after</p>');
    expect(stripSecretHtml('<div data-visibility>Hidden</div><p>after</p>', { isGm: false })).toBe(
      '<p>after</p>',
    );
    expect(stripSecretHtml('<div data-visibility="gm"', { isGm: false })).toBe('');
  });

  it('does not treat a slash on a non-void element as self-closing in HTML', () => {
    expect(
      stripSecretHtml('<div class="secret"/><p>hidden too</p>', { isGm: false }),
    ).toBe('');
    expect(
      stripSecretHtml('<p>Open</p><div class="secret" /><p>hidden too</p>', { isGm: false }),
    ).toBe('<p>Open</p>');
  });
});

describe('document integrity across ACL filtering (7.6.2.HF1)', () => {
  function makeActor() {
    return createDocument('Actor', {
      name: 'Keeper',
      type: 'npc',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: {
          [OWNER.id]: OWNERSHIP_LEVELS.OWNER,
          [OBSERVER.id]: OWNERSHIP_LEVELS.OBSERVER,
          [LIMITED.id]: OWNERSHIP_LEVELS.LIMITED,
        },
      },
      system: {
        details: {
          publicNotes:
            '  <p>Public</p><p data-visibility="owner">Owner</p><p data-visibility="gm">GM</p>\n',
          nested: { list: ['a', { deep: 'public' }] },
        },
        attributes: { hp: { value: 10, max: 10 } },
      },
      items: [
        createDocument('Item', {
          name: 'Action',
          type: 'action',
          ownership: {
            default: OWNERSHIP_LEVELS.OBSERVER,
            users: { [OWNER.id]: OWNERSHIP_LEVELS.OWNER },
          },
          system: {
            description:
              ' <p>All</p>\n<p data-visibility="owner">Owner action</p><p data-visibility="gm">GM action</p> ',
            nested: { tags: ['public'] },
          },
        }),
      ],
    });
  }

  it('GM -> Observer -> GM neither mutates the host document nor another user view', () => {
    const actor = makeActor();
    const snapshot = JSON.stringify(actor);

    const forGm = filterDocumentForUser('Actor', actor, GM)!;
    const forObserver = filterDocumentForUser('Actor', actor, OBSERVER)!;
    const forGmAgain = filterDocumentForUser('Actor', actor, GM)!;

    expect(JSON.stringify(actor)).toBe(snapshot);
    expect(JSON.stringify(forGm)).toBe(JSON.stringify(actor));
    expect(JSON.stringify(forGmAgain)).toBe(JSON.stringify(actor));
    expect(forObserver.system.details.publicNotes).toBe('  <p>Public</p>\n');
    expect(forObserver.items[0]?.system.description).toBe(' <p>All</p>\n ');

    // Every level is an independent clone.
    expect(forGm).not.toBe(actor);
    expect(forGm).not.toBe(forGmAgain);
    expect(forGm.system).not.toBe(actor.system);
    expect(forGm.system.details).not.toBe(actor.system.details);
    expect(forGm.system.details.nested).not.toBe(actor.system.details.nested);
    expect(forGm.system.details.nested.list).not.toBe(actor.system.details.nested.list);
    expect(forGm.items).not.toBe(actor.items);
    expect(forGm.items[0]).not.toBe(actor.items[0]);
    expect(forGm.items[0]?.system).not.toBe(actor.items[0]?.system);
    expect(forGm.items[0]?.system.nested.tags).not.toBe(actor.items[0]?.system.nested.tags);
    expect(forObserver.items[0]).not.toBe(forGm.items[0]);

    forGm.system.details.nested.list.push('mutated');
    forGm.items[0]!.system.nested.tags.push('mutated');
    forGm.items.push(forGm.items[0]!);
    expect(actor.system.details.nested.list).toEqual(['a', { deep: 'public' }]);
    expect(actor.items[0]?.system.nested.tags).toEqual(['public']);
    expect(actor.items).toHaveLength(1);
    expect(JSON.stringify(forObserver)).not.toContain('mutated');
  });

  it('Owner -> Observer -> Owner keeps per-role visibility without cumulative loss', () => {
    const actor = makeActor();
    const snapshot = JSON.stringify(actor);

    const owner1 = filterDocumentForUser('Actor', actor, OWNER)!;
    const observer = filterDocumentForUser('Actor', actor, OBSERVER)!;
    const owner2 = filterDocumentForUser('Actor', actor, OWNER)!;

    const ownerNotes = '  <p>Public</p><p data-visibility="owner">Owner</p>\n';
    expect(owner1.system.details.publicNotes).toBe(ownerNotes);
    expect(owner2.system.details.publicNotes).toBe(ownerNotes);
    expect(owner1.items[0]?.system.description).toBe(
      ' <p>All</p>\n<p data-visibility="owner">Owner action</p> ',
    );
    expect(observer.system.details.publicNotes).toBe('  <p>Public</p>\n');
    expect(observer.items[0]?.system.description).toBe(' <p>All</p>\n ');
    expect(JSON.stringify(actor)).toBe(snapshot);
  });

  it('serves two players with different rights independently', () => {
    const actor = makeActor();
    const snapshot = JSON.stringify(actor);
    const ownerView = filterDocumentForUser('Actor', actor, OWNER)!;
    const observerView = filterDocumentForUser('Actor', actor, OBSERVER)!;
    const limitedView = filterDocumentForUser('Actor', actor, LIMITED)!;
    const playerView = filterDocumentForUser('Actor', actor, PLAYER);

    expect(ownerView.system.details.publicNotes).toContain('Owner');
    expect(observerView.system.details.publicNotes).not.toContain('Owner');
    expect(observerView.system.details.publicNotes).not.toContain('GM');
    expect(limitedView.system).toEqual({});
    expect(limitedView.items).toEqual([]);
    expect(playerView).toBeNull();
    expect(ownerView).not.toBe(observerView);
    expect(ownerView.system.details).not.toBe(observerView.system.details);
    expect(JSON.stringify(actor)).toBe(snapshot);
  });

  it('reflects ownership changes during a session without changing previous snapshots', () => {
    const actor = makeActor();
    const before = filterDocumentForUser('Actor', actor, OBSERVER)!;
    expect(before.system.details.publicNotes).toBe('  <p>Public</p>\n');

    actor.ownership.users[OBSERVER.id] = OWNERSHIP_LEVELS.OWNER;
    const afterPromote = filterDocumentForUser('Actor', actor, OBSERVER)!;
    expect(afterPromote.system.details.publicNotes).toBe(
      '  <p>Public</p><p data-visibility="owner">Owner</p>\n',
    );
    // A snapshot already sent to the client stays as it was built.
    expect(before.system.details.publicNotes).toBe('  <p>Public</p>\n');
    expect(before.items[0]?.system.description).not.toContain('Owner action');

    actor.ownership.users[OBSERVER.id] = OWNERSHIP_LEVELS.LIMITED;
    const demoted = filterDocumentForUser('Actor', actor, OBSERVER)!;
    expect(demoted.system).toEqual({});
    expect(afterPromote.system.details.publicNotes).toContain('Owner');
    expect(actor.items[0]?.system.description).toContain('GM action');
  });

  it('keeps embedded items independent from Actor and from each other', () => {
    const actor = makeActor();
    const secondItem = createDocument('Item', {
      name: 'Second',
      type: 'action',
      system: {
        description: '<p data-visibility="gm">gm2</p><p>public2</p>',
        nested: { list: [1, 2] },
      },
    });
    actor.items.push(secondItem);
    const snapshot = JSON.stringify(actor);

    const forOwner = filterDocumentForUser('Actor', actor, OWNER)!;
    const forObserver = filterDocumentForUser('Actor', actor, OBSERVER)!;

    expect(forObserver.items).toHaveLength(2);
    expect(forObserver.items[1]?.system.description).toBe('<p>public2</p>');
    expect(forOwner.items[1]?.system.description).toBe('<p>public2</p>');
    expect(forOwner.items[0]?.system.description).not.toContain('GM action');
    expect(forObserver.items[0]?.system.description).not.toContain('Owner action');

    forObserver.items[0]!.system.nested.tags.push('observer');
    forObserver.items[1]!.system.nested.list.push(3);
    expect(JSON.stringify(actor)).toBe(snapshot);
    expect(forOwner.items[0]?.system.nested.tags).toEqual(['public']);
    expect(forOwner.items[1]?.system.nested.list).toEqual([1, 2]);
  });

  it('is idempotent when filtering the same or an already filtered document', () => {
    const actor = makeActor();
    const directObserver = filterDocumentForUser('Actor', actor, OBSERVER)!;
    const filteredGm = filterDocumentForUser('Actor', filterDocumentForUser('Actor', actor, GM)!, OBSERVER)!;
    const filteredOwner = filterDocumentForUser('Actor', filterDocumentForUser('Actor', actor, OWNER)!, OBSERVER)!;
    const filteredTwice = filterDocumentForUser('Actor', filterDocumentForUser('Actor', actor, OBSERVER)!, OBSERVER)!;
    const filteredRepeatedDirect = filterDocumentForUser('Actor', actor, OBSERVER)!;

    expect(JSON.stringify(filteredGm)).toBe(JSON.stringify(directObserver));
    expect(JSON.stringify(filteredOwner)).toBe(JSON.stringify(directObserver));
    expect(JSON.stringify(filteredTwice)).toBe(JSON.stringify(directObserver));
    expect(JSON.stringify(filteredRepeatedDirect)).toBe(JSON.stringify(directObserver));
    expect(stripSecretHtml(directObserver.system.details.publicNotes, { isGm: false })).toBe(
      directObserver.system.details.publicNotes,
    );
  });

  it('keeps Item, Journal and Chat filters independent and repeatable', () => {
    const item = createDocument('Item', {
      name: 'Trap',
      ownership: {
        default: OWNERSHIP_LEVELS.OBSERVER,
        users: { [OWNER.id]: OWNERSHIP_LEVELS.OWNER },
      },
      system: {
        description:
          '  <p>All</p>\n<p data-visibility="owner">Owner</p><p data-visibility="gm">GM</p> ',
        nested: { values: ['a'] },
      },
    });
    const itemSnapshot = JSON.stringify(item);
    const itemOwner = filterDocumentForUser('Item', item, OWNER)!;
    const itemOwnerSnapshot = JSON.stringify(itemOwner);
    const itemObserver = filterDocumentForUser('Item', item, OBSERVER)!;
    expect(itemOwner.system.description).toBe('  <p>All</p>\n<p data-visibility="owner">Owner</p> ');
    expect(itemObserver.system.description).toBe('  <p>All</p>\n ');
    itemOwner.system.nested.values.push('changed');
    expect(JSON.stringify(item)).toBe(itemSnapshot);
    expect(JSON.stringify(filterDocumentForUser('Item', item, OWNER)!)).toBe(itemOwnerSnapshot);

    const journal = createDocument('JournalEntry', {
      name: 'Notes',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      pages: [
        createDocument('JournalPage', {
          type: 'text',
          name: 'Page',
          content: '  <p>All</p>\n<div class="secret">Hidden</div><p data-visibility="owner">Owner</p> ',
        }),
      ],
    });
    const journalSnapshot = JSON.stringify(journal);
    const pageObserver = filterDocumentForUser('JournalEntry', journal, OBSERVER)!.pages[0];
    expect(pageObserver?.type === 'text' ? pageObserver.content : '').toBe(
      '  <p>All</p>\n ',
    );
    const pageTwice = filterDocumentForUser(
      'JournalEntry',
      filterDocumentForUser('JournalEntry', journal, OBSERVER)!,
      OBSERVER,
    )!.pages[0];
    expect(pageTwice?.type === 'text' ? pageTwice.content : '').toBe(
      '  <p>All</p>\n ',
    );
    expect(JSON.stringify(journal)).toBe(journalSnapshot);

    const chatHtml =
      '  <p>Open</p>\n<p data-visibility="gm">GM @Check[type:will|dc:43|showdc:gm]</p>' +
      '<p>Public @Check[type:will|dc:43|showdc:gm]</p>  ';
    const chat = createDocument('ChatMessage', {
      author: GM.id,
      content: chatHtml,
      speaker: { scene: null, actor: null, token: null, alias: 'GM' },
      rolls: [{ notes: [{ text: '  note <span class="secret">hidden</span>  ' }] }],
    });
    const chatSnapshot = JSON.stringify(chat);
    const seen = filterDocumentForUser('ChatMessage', chat, OBSERVER)!;
    expect(seen.content.startsWith('  <p>Open</p>\n<p>Public ')).toBe(true);
    expect(seen.content.endsWith('</p>  ')).toBe(true);
    expect(seen.content).not.toContain('GM');
    expect((seen.rolls[0] as { notes: { text: string }[] }).notes[0]?.text).toBe('  note   ');
    const checks = [...seen.content.matchAll(CHECK_TAG)].flatMap((m) =>
      splitCheckParams(parseLinkParams(m[1]!)),
    );
    expect(checks).toHaveLength(1);
    expect(checks[0]?.['dc']).toBe('#1');
    expect(hiddenCheckParams(chat.content, checks[0]!)).toMatchObject({ type: 'will', dc: '43' });

    const seenAgain = filterDocumentForUser(
      'ChatMessage',
      filterDocumentForUser('ChatMessage', chat, OBSERVER)!,
      OBSERVER,
    )!;
    expect(seenAgain.content).toBe(seen.content);
    expect(JSON.stringify(chat)).toBe(chatSnapshot);
  });

  it('filters collections without sharing nested state between users', () => {
    const actors = [makeActor(), makeActor()];
    const snapshot = JSON.stringify(actors);
    const observers = filterCollectionForUser('Actor', actors, OBSERVER);
    const owners = filterCollectionForUser('Actor', actors, OWNER);
    expect(observers).toHaveLength(2);
    expect(owners).toHaveLength(2);
    expect(observers[0]).not.toBe(owners[0]);
    expect(observers[0]?.system.details).not.toBe(owners[0]?.system.details);
    observers[0]!.system.details.nested.list.push('mutated');
    expect(owners[0]?.system.details.nested.list).toEqual(['a', { deep: 'public' }]);
    expect(JSON.stringify(actors)).toBe(snapshot);
  });
});
