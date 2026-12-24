/** Spaces, controls, joiners, variation selectors and the "filler" letters that draw nothing. */
const UNSEEN = /[\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\u2800]/gu;

/** True when a text shows nothing: zero-width characters alone are an empty box, though trim() keeps them. */
export const isBlank = (text: string): boolean => text.replace(UNSEEN, '') === '';
