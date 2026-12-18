import { signal } from '@preact/signals';
import { navigate } from '../lib/router';

/**
 * Page that should open already in edit mode.
 *
 * A collection's cards live on the collection's own page, so the gear on a
 * collection element edits the *container*, not the cards inside it. This is
 * how "edit the cards in this collection" gets you there in one tap instead of
 * navigating and then hunting for the pencil.
 */
export const editOnArrive = signal<string | null>(null);

/** a page is in edit mode right now: the unlocked pill then sits in the edit
    bar instead of floating over it (GridPage sets it, PinLock reads it) */
export const pageEditing = signal(false);

export function openPageForEditing(pageId: string): void {
  editOnArrive.value = pageId;
  navigate(pageId);
}
