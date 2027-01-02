import { describe, expect, it } from 'vitest';
import { USER_ROLES } from '../documents/index.js';
import {
  DEFAULT_WORLD_PERMISSIONS,
  WORLD_PERMISSION_KEYS,
  canCreateDocument,
  hasWorldPermission,
  normalizeWorldPermissions,
} from './index.js';
import { HotkeyManager, normalizeComboString, normalizeKeyCombo } from '../vtt/workspace/index.js';

const player = { id: 'p', role: USER_ROLES.PLAYER };
const trusted = { id: 't', role: USER_ROLES.TRUSTED };
const assistant = { id: 'a', role: USER_ROLES.ASSISTANT };
const nobody = { id: 'n', role: USER_ROLES.NONE };

describe('role permission matrix (phase 20)', () => {
  it('keeps the previous defaults: players draw, trusted players also create actors and journals', () => {
    expect(canCreateDocument('Drawing', player)).toBe(true);
    expect(canCreateDocument('Region', player)).toBe(true);
    expect(canCreateDocument('Actor', player)).toBe(false);
    expect(canCreateDocument('Actor', trusted)).toBe(true);
    expect(canCreateDocument('JournalEntry', trusted)).toBe(true);
    expect(canCreateDocument('Token', trusted)).toBe(false);
    expect(canCreateDocument('Item', trusted)).toBe(false);
    expect(canCreateDocument('ChatMessage', player)).toBe(true);
    expect(canCreateDocument('Setting', trusted)).toBe(false);
  });

  it('game masters always pass, users without a role never do', () => {
    const none = normalizeWorldPermissions(
      Object.fromEntries(WORLD_PERMISSION_KEYS.map((k) => [k, []])),
    );
    for (const key of WORLD_PERMISSION_KEYS) {
      // All but one: code on the machine of the GM runs only with the GM's leave
      expect(hasWorldPermission(assistant, key, none)).toBe(key !== 'regionScript');
      expect(hasWorldPermission({ id: 'gm', role: USER_ROLES.GM }, key, none)).toBe(true);
      expect(hasWorldPermission(player, key, none)).toBe(false);
      expect(hasWorldPermission(nobody, key, DEFAULT_WORLD_PERMISSIONS)).toBe(false);
    }
  });

  it('reads untrusted data safely: unknown roles and keys are dropped, missing keys take defaults', () => {
    const matrix = normalizeWorldPermissions({
      drawingCreate: [USER_ROLES.TRUSTED, USER_ROLES.GM, 99, 'x'],
      tokenCreate: [USER_ROLES.PLAYER],
      hack: [USER_ROLES.PLAYER],
      regionScript: [USER_ROLES.PLAYER, USER_ROLES.ASSISTANT],
      doorToggle: 'yes',
    });
    expect(matrix.drawingCreate).toEqual([USER_ROLES.TRUSTED]);
    expect(matrix.tokenCreate).toEqual([USER_ROLES.PLAYER]);
    expect(matrix.regionScript).toEqual([USER_ROLES.ASSISTANT]);
    expect(matrix.doorToggle).toEqual(DEFAULT_WORLD_PERMISSIONS.doorToggle);
    expect(Object.keys(matrix).sort()).toEqual([...WORLD_PERMISSION_KEYS].sort());
    expect(normalizeWorldPermissions(null)).toEqual(normalizeWorldPermissions({}));

    expect(canCreateDocument('Drawing', player, matrix)).toBe(false);
    expect(canCreateDocument('Drawing', trusted, matrix)).toBe(true);
    expect(canCreateDocument('Token', player, matrix)).toBe(true);
  });
});

describe('rebindable hotkeys (phase 20)', () => {
  it('reads letters and digits from the physical key, so the Russian layout works', () => {
    expect(normalizeKeyCombo({ key: 'а', code: 'KeyF' })).toBe('F');
    expect(normalizeKeyCombo({ key: 'е', code: 'KeyT', ctrlKey: true })).toBe('Ctrl+T');
    expect(normalizeKeyCombo({ key: '!', code: 'Digit1', shiftKey: true })).toBe('Shift+1');
    expect(normalizeKeyCombo({ key: 'ArrowRight', altKey: true })).toBe('Alt+Right');
    expect(normalizeKeyCombo({ key: ' ', code: 'Space' })).toBe('Space');
    expect(normalizeComboString(' shift + ctrl + k ')).toBe('Ctrl+Shift+K');
    expect(normalizeComboString('alt+arrowleft')).toBe('Alt+Left');
    expect(normalizeComboString('')).toBe('');
  });

  it('has no conflicts out of the box and binds every layer, hotbar slot and canvas action', () => {
    const hk = new HotkeyManager();
    expect(hk.findConflicts()).toEqual([]);
    expect(hk.resolveAction({ key: '3', code: 'Digit3', altKey: true })).toBe('layer.3');
    expect(hk.resolveAction({ key: '0', code: 'Digit0' })).toBe('hotbar.10');
    expect(hk.resolveAction({ key: 'Delete' })).toBe('object.delete');
    expect(hk.resolveAction({ key: 'z', code: 'KeyZ', ctrlKey: true })).toBe('edit.undo');
    // Unbound sidebar actions never match.
    expect(hk.comboOf('sidebar.chat')).toBe('');
  });

  it('reports conflicts, stores only overrides and restores them', () => {
    const hk = new HotkeyManager();
    let changes = 0;
    hk.onChange(() => changes++);
    expect(hk.conflictsWith('sidebar.chat', 'ctrl+k')).toEqual(['search.quickInsert']);

    hk.rebind('sidebar.chat', 'Ctrl+K');
    expect(hk.findConflicts()).toEqual([
      { combo: 'Ctrl+K', actionIds: ['search.quickInsert', 'sidebar.chat'] },
    ]);
    expect(hk.resolveActions({ key: 'k', code: 'KeyK', ctrlKey: true })).toEqual([
      'search.quickInsert',
      'sidebar.chat',
    ]);

    hk.unbind('search.quickInsert');
    hk.rebind('game.pause', 'Ctrl+P');
    expect(hk.exportOverrides()).toEqual({
      'sidebar.chat': 'Ctrl+K',
      'search.quickInsert': '',
      'game.pause': 'Ctrl+P',
    });

    const restored = new HotkeyManager();
    restored.applyOverrides({ ...hk.exportOverrides(), unknown: 'X', 'canvas.fit': 42 });
    expect(restored.comboOf('sidebar.chat')).toBe('Ctrl+K');
    expect(restored.comboOf('search.quickInsert')).toBe('');
    expect(restored.comboOf('canvas.fit')).toBe('F');
    expect(restored.findConflicts()).toEqual([]);

    hk.reset('game.pause');
    expect(hk.comboOf('game.pause')).toBe('Space');
    hk.resetAll();
    expect(hk.exportOverrides()).toEqual({});
    expect(changes).toBe(5);
  });
});
