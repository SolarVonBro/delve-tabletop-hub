import { describe, expect, it } from 'vitest';
import { USER_ROLES, type JournalCheckSource, type TextLinkRef } from '@delve/shared';
import {
  HostedCheckUnavailableError,
  resolveJournalCheckLink,
  type JournalCheckSourceResolver,
} from './journalCheckLinks';

const source: JournalCheckSource = {
  kind: 'journal-page',
  journalEntryId: 'journal-1',
  pageId: 'page-1',
  referenceId: 'REF123',
};

const resolver = (result: ReturnType<JournalCheckSourceResolver['resolveJournalCheckSource']>) =>
  ({ resolveJournalCheckSource: () => result }) satisfies JournalCheckSourceResolver;

describe('journal-page link resolution on the host', () => {
  it('replaces every client parameter with the host original and keeps the source', () => {
    const link: TextLinkRef = {
      params: { type: 'will', dc: '1', showdc: 'all', adjustment: '99', immutable: 'true' },
      checkSource: source,
    };
    const resolved = resolveJournalCheckLink(
      link,
      { id: 'u1', role: USER_ROLES.PLAYER },
      resolver({
        ok: true,
        params: { type: 'will', dc: '43', showdc: 'gm', adjustment: '-2' },
      }),
    );
    expect(resolved.params).toEqual({ type: 'will', dc: '43', showdc: 'gm', adjustment: '-2' });
    expect(resolved.checkSource).toEqual(source);
  });

  it('rejects stale, foreign or missing resolvers and leaves ordinary links alone', () => {
    for (const reason of ['unavailable', 'forbidden', 'stale', 'invalid'] as const) {
      expect(() =>
        resolveJournalCheckLink(
          { params: { type: 'will', dc: '#j:REF123' }, checkSource: source },
          { id: 'u1', role: USER_ROLES.PLAYER },
          resolver({ ok: false, reason }),
        ),
      ).toThrow(HostedCheckUnavailableError);
    }
    expect(() =>
      resolveJournalCheckLink(
        { params: { type: 'will', dc: '#j:REF123' }, checkSource: source },
        { id: 'u1', role: USER_ROLES.PLAYER },
        null,
      ),
    ).toThrow(/CHECK_UNAVAILABLE/);
    const ordinary: TextLinkRef = { params: { type: 'will', dc: '20' } };
    expect(resolveJournalCheckLink(ordinary, { id: 'u1', role: 1 }, null)).toBe(ordinary);
  });

  it('anchors a chat-message source to the authoritative message id', () => {
    const calls: unknown[] = [];
    const chatSource = {
      kind: 'chat-message' as const,
      messageId: 'message-1',
      referenceId: 'cc:REF.0.0',
    };
    const resolved = resolveJournalCheckLink(
      {
        messageId: 'tampered-message',
        params: { type: 'will', dc: '#j:cc:REF.0.0', adjustment: '99' },
        checkSource: chatSource,
      },
      { id: 'u1', role: USER_ROLES.PLAYER },
      {
        resolveJournalCheckSource: () => ({ ok: false, reason: 'unavailable' }),
        resolveDocumentCheckSource: (_user, source) => {
          calls.push(source);
          return { ok: true, params: { type: 'will', dc: '43', showdc: 'gm' } };
        },
      },
    );
    expect(resolved.messageId).toBe('message-1');
    expect(resolved.params).toEqual({ type: 'will', dc: '43', showdc: 'gm' });
    expect(calls).toEqual([chatSource]);
  });

  it('resolves actor, item and token sources through the document resolver', () => {
    const actorSource = {
      kind: 'actor' as const,
      actorId: 'actor-1',
      referenceId: 'ac:REF.0.0',
    };
    const calls: unknown[] = [];
    const resolver: JournalCheckSourceResolver = {
      resolveJournalCheckSource: () => ({ ok: false, reason: 'unavailable' }),
      resolveDocumentCheckSource: (_user, source) => {
        calls.push(source);
        return { ok: true, params: { type: 'will', dc: '27', showdc: 'gm' } };
      },
    };
    const resolved = resolveJournalCheckLink(
      { params: { type: 'will', dc: '#j:ac:REF.0.0' }, checkSource: actorSource },
      { id: 'u1', role: USER_ROLES.PLAYER },
      resolver,
    );
    expect(resolved.params).toEqual({ type: 'will', dc: '27', showdc: 'gm' });
    expect(calls).toEqual([actorSource]);
  });
});
