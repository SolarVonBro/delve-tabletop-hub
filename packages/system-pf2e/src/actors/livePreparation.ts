import type { Pf2ePrepareOptions } from './prepareCharacter.js';

/**
 * Variant rules and actors of the running world. The data pipeline prepares actors with them, and so does
 * a check, which prepares both creatures again for one roll.
 */
let current: () => Pf2ePrepareOptions = () => ({});

export function setLivePreparation(options: () => Pf2ePrepareOptions): void {
  current = options;
}

export const livePreparation = (): Pf2ePrepareOptions => current();
