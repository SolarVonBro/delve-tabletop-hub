import { describe, expect, it } from 'vitest';
import { OWNERSHIP_LEVELS, USER_ROLES, createDocument } from '../../documents/index.js';
import {
  filterDocumentForUser,
  serializeJournalCheckParams,
  visibleJournalChecks,
  type AclUser,
  type JournalCheckFilterInput,
} from '../../acl/index.js';
import {
  CHECK_TAG,
  JOURNAL_CHECK_REF_PARAM,
  journalCheckReferenceId,
  parseLinkParams,
  splitCheckParams,
} from '../links/index.js';
import { parseCheckEnricher } from './journalController.js';

const GM: AclUser = { id: 'u-gm', role: USER_ROLES.GM };
const OWNER: AclUser = { id: 'u-owner', role: USER_ROLES.PLAYER };
const PLAYER: AclUser = { id: 'u-player', role: USER_ROLES.PLAYER };

function journalWith(content: string) {
  return createDocument('JournalEntry', {
    name: 'Notes',
    ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    pages: [
      createDocument('JournalPage', {
        type: 'text',
        name: 'Page',
        content,
      }),
    ],
  });
}

const makeHook = () => {
  const calls: JournalCheckFilterInput[] = [];
  const journalCheck = (input: JournalCheckFilterInput) => {
    calls.push(input);
    const ref = `R${input.checkIndex}V${input.variantIndex}`;
    return serializeJournalCheckParams(input.params, ref, input.viewer);
  };
  return { calls, journalCheck };
};

describe('JournalPage check links', () => {
  it('numbers visible checks by the original text even when a hidden block came before them', () => {
    const journal = journalWith(
      '<p data-visibility="gm">@Check[type:will|dc:99|showdc:gm]</p>' +
        '<p>@Check[type:will|dc:43|adjustment:-2|showdc:gm]{Will}</p>',
    );
    const { calls, journalCheck } = makeHook();
    const seen = filterDocumentForUser('JournalEntry', journal, PLAYER, { journalCheck })!;
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ checkIndex: 1, variantIndex: 0 });
    const content = seen.pages[0]!.type === 'text' ? seen.pages[0]!.content : '';
    expect(content).not.toContain('99');
    expect(content).not.toContain('43');
    expect(content).not.toContain('adjustment');
    expect(content).toContain('dc:#j:R1V0');
    expect(content).toContain('{Will}');
    expect(JSON.stringify(journal)).toContain('dc:43');
    expect(JSON.stringify(journal)).toContain('dc:99');
  });

  it('keeps public and allowed owner DCs, hides owner DC from an observer, and preserves multi-variant links', () => {
    const journal = journalWith(
      '@Check[type:reflex|dc:15|showdc:all]{Reflex}' +
        '@Check[type:fortitude|dc:17|showdc:owner]{Fort}' +
        '@Check[type:arcana,religion|dc:20|adjustment:0,-2|showdc:all]{Lore}',
    );
    const ownerJournal = createDocument('JournalEntry', {
      ...journal,
      pages: journal.pages.map((page) => ({
        ...page,
        ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: { [OWNER.id]: OWNERSHIP_LEVELS.OWNER } },
      })),
    });

    const ownerHook = makeHook();
    const ownerSeen = filterDocumentForUser('JournalEntry', ownerJournal, OWNER, {
      journalCheck: ownerHook.journalCheck,
    })!;
    const ownerContent = ownerSeen.pages[0]!.type === 'text' ? ownerSeen.pages[0]!.content : '';
    expect(ownerContent).toContain('dc:15');
    expect(ownerContent).toContain('dc:17');
    expect(ownerContent).toContain('dc:20');
    expect(ownerContent).toContain('showdc:owner');
    // Three tags, four variants: the multi-variant link has two distinct references.
    expect(ownerHook.calls.map((call) => [call.checkIndex, call.variantIndex])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 1],
    ]);
    const tags = [...ownerContent.matchAll(CHECK_TAG)];
    const lore = splitCheckParams(parseLinkParams(tags[2]![1]!));
    expect(lore.map((variant) => variant['type'])).toEqual(['arcana', 'religion']);
    expect(lore.map((variant) => variant['adjustment'])).toEqual([undefined, '-2']);
    expect(lore.map((variant) => variant[JOURNAL_CHECK_REF_PARAM])).toEqual(['R2V0', 'R2V1']);
    expect(lore.every((variant) => variant['dc'] === '20')).toBe(true);

    const playerSeen = filterDocumentForUser('JournalEntry', ownerJournal, PLAYER, {
      journalCheck: makeHook().journalCheck,
    })!;
    const playerContent =
      playerSeen.pages[0]!.type === 'text' ? playerSeen.pages[0]!.content : '';
    expect(playerContent).toContain('dc:15');
    expect(playerContent).toContain('dc:20');
    expect(playerContent).not.toContain('dc:17');
    expect(playerContent).not.toContain('17');
    expect(playerContent).toContain('dc:#j:R1V0');
  });

  it('gives identical checks and variants distinct references and preserves them on re-filtering', () => {
    const journal = journalWith(
      '@Check[type:will|dc:43|showdc:gm]{Will}' +
        '@Check[type:will|dc:43|showdc:gm]{Will}',
    );
    const { calls, journalCheck } = makeHook();
    const seen = filterDocumentForUser('JournalEntry', journal, PLAYER, { journalCheck })!;
    expect(calls.map((call) => call.checkIndex)).toEqual([0, 1]);
    const content = seen.pages[0]!.type === 'text' ? seen.pages[0]!.content : '';
    const tags = [...content.matchAll(CHECK_TAG)].map((match) => parseLinkParams(match[1]!));
    expect(tags.map((params) => params['dc'])).toEqual(['#j:R0V0', '#j:R1V0']);
    expect(journalCheckReferenceId(tags[0]!)).toBe('R0V0');
    expect(journalCheckReferenceId(tags[1]!)).toBe('R1V0');

    // The player's window filters the already-filtered host copy again: references survive.
    const again = filterDocumentForUser('JournalEntry', seen, PLAYER)!;
    const againContent = again.pages[0]!.type === 'text' ? again.pages[0]!.content : '';
    expect(againContent).toBe(content);
    const hidden = parseCheckEnricher(
      'type:will|dc:#j:R0V0',
      'Will',
      { journalEntryId: journal.id, pageId: journal.pages[0]!.id },
    );
    expect(hidden.dcHidden).toBe(true);
    expect(hidden.checkSource).toEqual({
      kind: 'journal-page',
      journalEntryId: journal.id,
      pageId: journal.pages[0]!.id,
      referenceId: 'R0V0',
    });
  });

  it('keeps the original document intact and lets the GM see everything', () => {
    const content = '@Check[type:will|dc:43|adjustment:-2|showdc:gm]{Will}';
    const journal = journalWith(content);
    const before = JSON.stringify(journal);
    const { journalCheck } = makeHook();
    const player = filterDocumentForUser('JournalEntry', journal, PLAYER, { journalCheck })!;
    expect(player.pages[0]!.type === 'text' ? player.pages[0]!.content : '').not.toContain('43');
    const gm = filterDocumentForUser('JournalEntry', journal, GM, { journalCheck })!;
    expect(gm.pages[0]!.type === 'text' ? gm.pages[0]!.content : '').toBe(content);
    expect(JSON.stringify(journal)).toBe(before);
    expect(visibleJournalChecks(content, { isGm: false })).toHaveLength(1);
  });

  it('hides every variant of a multi-statistic hidden check with its own reference', () => {
    const journal = journalWith(
      '@Check[type:arcana,religion|dc:41|adjustment:-2,0|showdc:gm]{Lore}',
    );
    const { calls, journalCheck } = makeHook();
    const seen = filterDocumentForUser('JournalEntry', journal, PLAYER, { journalCheck })!;
    expect(calls.map((call) => [call.checkIndex, call.variantIndex])).toEqual([
      [0, 0],
      [0, 1],
    ]);
    const content = seen.pages[0]!.type === 'text' ? seen.pages[0]!.content : '';
    expect(content).not.toContain('41');
    expect(content).not.toContain('adjustment');
    const raw = [...content.matchAll(CHECK_TAG)][0]![1]!;
    const variants = splitCheckParams(parseLinkParams(raw));
    expect(variants.map((variant) => variant['type'])).toEqual(['arcana', 'religion']);
    expect(variants.map((variant) => variant['dc'])).toEqual(['#j:R0V0', '#j:R0V1']);
  });

  it('never leaves a hidden journal check link in a player chat message roll', () => {
    const source = {
      kind: 'journal-page' as const,
      journalEntryId: 'journal-1',
      pageId: 'page-1',
      referenceId: 'REF1',
    };
    const message = createDocument('ChatMessage', {
      author: 'gm',
      speaker: { scene: null, actor: null, token: null, alias: 'GM' },
      rolls: [
        {
          kind: 'check',
          dc: 43,
          dcHidden: true,
          check: {
            action: 'statistic',
            statistic: 'will',
            link: { params: { type: 'will', dc: '43', showdc: 'gm' }, checkSource: source },
          },
        },
      ],
    });
    const playerSeen = filterDocumentForUser('ChatMessage', message, PLAYER)!;
    expect(playerSeen.rolls[0]).not.toHaveProperty('dc');
    expect(playerSeen.rolls[0]).not.toHaveProperty('dcHidden');
    expect(JSON.stringify(playerSeen.rolls)).not.toContain('"dc":"43"');
    expect(
      (playerSeen.rolls[0] as Record<string, unknown>)['check'],
    ).not.toHaveProperty('link');
    const gmSeen = filterDocumentForUser('ChatMessage', message, GM)!;
    expect((gmSeen.rolls[0] as Record<string, unknown>)['dc']).toBe(43);
    expect(
      ((gmSeen.rolls[0] as Record<string, unknown>)['check'] as Record<string, unknown>)['link'],
    ).toBeDefined();
  });
});
