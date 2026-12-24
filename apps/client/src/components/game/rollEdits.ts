import { ref, shallowRef } from 'vue';
import { DiceEngine, type DamageFormulaPart, type RollEdits } from '@delve/shared';

const without = (list: readonly string[] | undefined, slug: string): string[] =>
  (list ?? []).filter((other) => other !== slug);

/**
 * What the user changes in the dialog of a roll. Every change goes to the parent, which has the roll
 * prepared again: a switched modifier may let another one of its type count.
 */
export function useRollEdits(changed: (edits: RollEdits) => void) {
  // The edits travel into messages: they stay plain objects, which can be copied
  const edits = shallowRef<RollEdits>({});
  const touched = ref(false);

  function change(patch: RollEdits): void {
    edits.value = { ...edits.value, ...patch };
    touched.value = true;
    changed(edits.value);
  }

  function toggle(slug: string, on: boolean): void {
    const { off, on: forced } = edits.value;
    change({
      off: on ? without(off, slug) : [...without(off, slug), slug],
      on: on ? [...without(forced, slug), slug] : without(forced, slug),
    });
  }

  return {
    edits,
    change,
    toggle,
    /** Nothing at all when the user has changed nothing. */
    result: (): RollEdits | undefined => (touched.value ? edits.value : undefined),
  };
}

export const signed = (value: number): string => (value < 0 ? String(value) : `+${value}`);

/** Number typed into a small field; an empty one means 1, as its placeholder says. */
export const typedNumber = (text: string): number =>
  /^[+-]?\d*$/.test(text.trim()) ? Number(text.trim() || 1) : NaN;

export const MODIFIER_TYPES = ['circumstance', 'item', 'status', 'untyped', 'ability', 'proficiency'];

const engine = new DiceEngine();

/** A damage formula by the types of the running game system. */
export const damagePartsOf = (formula: string): DamageFormulaPart[] =>
  formula ? engine.damageParts(formula) : [];
