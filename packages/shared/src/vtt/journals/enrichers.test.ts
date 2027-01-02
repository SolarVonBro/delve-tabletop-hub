import { describe, expect, it } from 'vitest';
import { DiceEngine, SeededRandomSource } from '../../dice/index.js';
import { USER_ROLES } from '../../documents/index.js';
import { ChatController } from '../chat/chatController.js';
import {
  enrichJournalHtml,
  parseCheckEnricher,
  parseDamageEnricher,
  parseTemplateEnricher,
  sanitizeEnrichedHtml,
} from './journalController.js';

describe('Phase 26 — Universal Enrichers & Rich Chat Card Metadata', () => {
  it('keeps a condition value written after its UUID link in the label', () => {
    const { html } = enrichJournalHtml(
      '<p>@UUID[Compendium.pf2e.conditionitems.Item.TBSHQspnbcqvEARn]{Frightened} 2.</p>',
      { isGm: true },
    );
    expect(html).toContain('data-label="Frightened 2"');
    expect(html).toContain('>Frightened 2</a>.');
    expect(html).not.toContain('>Frightened</a> 2');
  });

  it('parses @Check, @Damage, @Template, @UUID, @Localize, and [[/r ...]] cleanly', () => {
    const check = parseCheckEnricher('type:reflex|dc:24|basic:true|traits:fire,evocation');
    expect(check.type).toBe('reflex');
    expect(check.dc).toBe(24);
    expect(check.basic).toBe(true);
    expect(check.traits).toEqual(['fire', 'evocation']);

    const dmg = parseDamageEnricher('6d6[fire]|options:area-damage');
    expect(dmg.formula).toBe('6d6');
    expect(dmg.damageType).toBe('fire');
    expect(dmg.options).toEqual(['area-damage']);

    const burst = parseTemplateEnricher('type:burst|distance:20');
    expect(burst.templateType).toBe('circle');
    expect(burst.distance).toBe(20);

    const cone = parseTemplateEnricher('type:cone|distance:15');
    expect(cone.templateType).toBe('cone');
    expect(cone.distance).toBe(15);
    expect(cone.angle).toBe(90);

    const line = parseTemplateEnricher('type:line|distance:30|width:5');
    expect(line.templateType).toBe('ray');
    expect(line.distance).toBe(30);
    expect(line.width).toBe(5);
  });

  it('enriches HTML, strips GM secrets for players, and neutralizes XSS payloads', () => {
    const raw =
      '<p>Огненный шар наносит @Damage[6d6[fire]] в области @Template[type:burst|distance:20] ' +
      '(@Check[type:reflex|dc:24|basic:true]). См. @UUID[Compendium.pf2e.spells-srd.Item.Fireball]{Огненный шар}, ' +
      '@Localize[PF2E.TraitFire], [[/r 1d4+1]].</p>' +
      '<section class="secret"><p>Секретная ловушка</p></section>' +
      '<script>alert(1)</script><img src="x" onerror="alert(2)">';

    const playerView = enrichJournalHtml(raw, {
      isGm: false,
      localize: (k) => (k === 'PF2E.TraitFire' ? 'Огонь' : k),
    });

    expect(playerView.html).toContain('delve-damage-btn');
    expect(playerView.html).toContain('delve-template-btn');
    expect(playerView.html).toContain('delve-check-btn');
    expect(playerView.html).toContain('delve-uuid-link');
    expect(playerView.html).toContain('draggable="true"');
    expect(playerView.html).toContain('delve-inline-roll');
    expect(playerView.html).toContain('Огонь');
    expect(playerView.html).not.toContain('Секретная ловушка');
    expect(playerView.html).not.toContain('<script');
    expect(playerView.html).not.toContain('onerror');

    const gmView = enrichJournalHtml(raw, { isGm: true });
    expect(gmView.html).toContain('Секретная ловушка');

    expect(sanitizeEnrichedHtml('<a href="javascript:evil()">x</a>')).not.toContain('javascript:');

    // Delve Wiki inline markers (@Glyph, @Trait, @Ref) render as structured badges without raw syntax
    const wikiView = enrichJournalHtml(
      '<p>Активация: @Glyph[Reaction] (@Trait[Manipulate]{воздействие}). Урон @Ref{Ударом}.</p>',
    );
    expect(wikiView.html).toContain('delve-action-glyph');
    expect(wikiView.html).toContain('>R<');
    expect(wikiView.html).toContain('delve-inline-trait');
    expect(wikiView.html).toContain('воздействие');
    expect(wikiView.html).toContain('delve-inline-ref');
    expect(wikiView.html).toContain('Ударом');
    expect(wikiView.html).not.toContain('@Glyph');
    expect(wikiView.html).not.toContain('@Trait');
    expect(wikiView.html).not.toContain('@Ref');
  });

  it('stores Phase 26 chat card metadata and prevents double Undo Damage', () => {
    const chat = new ChatController({ diceEngine: new DiceEngine(new SeededRandomSource(11)) });
    const gm = { id: 'gm-1', name: 'Мастер', role: USER_ROLES.GM };

    const rollMsg = chat.postStructuredRoll(
      {
        label: 'Длинный меч',
        formula: '1d20 + 9',
        kind: 'attack',
        dc: 18,
        img: 'assets/pf2e-icons/equipment/weapons/longsword.webp',
        actionCost: '1',
        rollTwice: 'fortune',
        targetName: 'Гоблин',
        flanking: true,
        flatChecks: [
          {
            reasonRu: 'Цель скрыта',
            reasonEn: 'Target Concealed',
            dc: 5,
            rolled: 12,
            passed: true,
          },
        ],
      },
      { author: gm },
    );

    const first = rollMsg.rolls[0] as Record<string, unknown>;
    expect(first['img']).toContain('longsword.webp');
    expect(first['actionCost']).toBe('1');
    expect(first['rollTwice']).toBe('fortune');
    expect(first['targetName']).toBe('Гоблин');
    expect(first['flanking']).toBe(true);
    expect(Array.isArray(first['flatChecks'])).toBe(true);

    const reportMsg = chat.postCard(
      {
        title: 'Применение урона',
        content: '',
        template: { t: 'circle', distance: 20 },
        damageReport: {
          tokenId: 'tok-1',
          actorId: 'act-1',
          name: 'Гоблин',
          text: '{actor} получает 10 урона.',
        },
        damageUndo: { hp: 10 },
      },
      { author: gm },
    );

    expect(chat.exportLog('txt')).toContain('Гоблин получает 10 урона.');
    chat.patchRoll(reportMsg.id, { undone: true });
    const reloaded = chat.getAllMessages().find((m) => m.id === reportMsg.id);
    expect((reloaded?.rolls[0] as Record<string, unknown>)['undone']).toBe(true);
  });
});
