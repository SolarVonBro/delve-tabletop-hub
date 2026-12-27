import type { ChatCardActionPayload, ChatMessageDocument, RollDamageRef } from '@delve/shared';
import type { RerollResource, ShieldOption } from '@delve/sdk';
import type { DamageKinds } from '../../../state/damageKinds';

/** What a message card needs to know about the viewer and the world. */
export interface ChatCardContext {
  readonly isGm: boolean;
  readonly viewerId?: string;
  readonly resolveEntityIcon?: (
    img: string | null | undefined,
    category?: string,
  ) => string | null;
  readonly traitLabel?: (slug: string) => string;
  readonly damageKinds?: DamageKinds;
  /** The viewer owns the document of the message: `data-visibility="owner"` stays visible. */
  readonly viewerIsOwnerOf?: (msg: ChatMessageDocument) => boolean;
  /** The viewer may go on with the card: roll its attack and damage, place its area. */
  readonly canUseCard?: (msg: ChatMessageDocument) => boolean;
  /** Points that buy another roll of the check; `null` = it cannot be rolled again. */
  readonly rerollsOf?: (msg: ChatMessageDocument) => readonly RerollResource[] | null;
  /** Somebody on the scene is selected to deal damage to. */
  readonly hasSelection?: () => boolean;
  /** Shields the selected creature can choose from; `null` when nobody is selected. */
  readonly blockingShields?: () => readonly ShieldOption[] | null;
  /** An area of this card stands on the scene and the viewer may remove it. */
  readonly hasTemplate?: (msg: ChatMessageDocument) => boolean;
  /** Whose initiative the check can become; `null` when it cannot. */
  readonly initiativeOf?: (msg: ChatMessageDocument) => string | null;
  /** The pointer came to the message or left it: its creature is shown on the scene. */
  readonly onHover?: (msg: ChatMessageDocument, inside: boolean) => void;
  /** Selects the creature that speaks and shows it; the selected ones stay when asked. */
  readonly findSpeaker?: (msg: ChatMessageDocument, keepSelected: boolean) => void;
  /** Picture of the creature that speaks. */
  readonly portraitOf?: (msg: ChatMessageDocument) => string | null;
  readonly userOf?: (userId: string) => { readonly name: string; readonly color: string } | null;
}

/** A button of a card; the workspace adds who pressed it. */
export type ChatCardAction = Omit<ChatCardActionPayload, 'userId'>;

export type ChatMessageCommand = 'delete' | 'show' | 'hide' | 'popout' | 'inspect';

/** Which damage button of an attack card was pressed; a spell deals the same damage either way. */
export type DamageOutcome = RollDamageRef['outcome'];
