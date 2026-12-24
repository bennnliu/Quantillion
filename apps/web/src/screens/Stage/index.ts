/**
 * THE STAGE: one sheet of paper on which every screen is drawn.
 *
 * It owns the paper, the skyline, the command strip (with its <input>), the progress row and the help dialog's
 * place, and never unmounts them. Screens receive {game, actions} and put their content into named slots: plain
 * class names that the Stage positions for every layout. A screen may return a fragment with several slots.
 * Style what is inside a slot; leave its position, width and height to stage.css.
 *
 *   Slot class          Used by   Where
 *   .stage-lead         Landing   Above the strip, content centred (wide) or top-left (phone, keyboard).
 *   .stage-under        Landing   Directly at the strip: below it (wide), above it (phone).
 *   .stage-foot         Landing   Last line of the sheet, 36 px, left of the title block (wide), under the strip (phone).
 *   .stage-reveal       Reveal    From the strip's lower edge to the skyline (wide) or to the end of the screen
 *                                 (phone, keyboard). On phones the mini skyline is drawn on top of it, `--reveal-foot`
 *                                 (72 px) above the end and `--sky-h` (56 px) tall: lay out as
 *                                 `grid-template-rows: 1fr var(--sky-h) var(--reveal-foot)` and put the button in the
 *                                 last row. Wide: the Fat Tail sky uses the last 48 px, `--reveal-sky`.
 *   .stage-summary      Results   Above the skyline. Results is the one screen that flows and may scroll.
 *   .stage-schedule     Results   Below the skyline: table and actions.
 *
 * <html data-keyboard="open"> and `.stage[data-layout="wide" | "phone" | "keyboard"]` name the layout;
 * `.stage[data-short]` marks a wide sheet under 800 px or a phone under 700 px tall. JS: useStageLayout().
 *
 * The strip is only visible on landing, round and reveal. The Stage stamps the answer, prints the prompt as one
 * small line above the strip during the reveal, builds the tower in the skyline and calls actions.revealDone().
 * It blurs the input when the reveal starts; the reveal takes the keyboard from there.
 * The Stage also shows <SystemBanner/> in the right place, so screens only handle game.error === 'start'.
 *
 * See any state with `?state=…` (list in src/state/lab.ts).
 */

export { type StageLayout, useStageLayout } from './layout';
export { Stage } from './Stage';
