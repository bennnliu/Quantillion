import { useRef } from 'react';
import { type GameActions, type GameState, promptOf } from '../../state';
import { Chip, KeycapButton, OptionText, Quoted, StatusLine, type StatusLineProps, TimerLine } from '../../ui';
import { useFit } from '../Stage/layout';
import './round.css';

export const STATUS_ID = 'round-status';

interface Props {
  game: GameState;
  actions: GameActions;
}

/** The prompt and the clock. The strip between them and the status line belongs to the Stage. */
export function RoundPanel({ game, actions }: Props) {
  const prompt = promptOf(game);
  const current = game.run?.current;
  const lead = useRef<HTMLElement>(null);
  useFit(lead, prompt ? prompt.text + prompt.scope : '');
  if (!prompt) return null;
  const phase = game.phase === 'countdown' ? 'countdown' : game.phase === 'closing' ? 'closed' : 'running';
  return (
    <>
      <section className="stage-lead round-lead" key={game.round} ref={lead} aria-label={`Prompt ${game.round + 1}`}>
        <div className="t-kicker round-kicker">{prompt.category}</div>
        <h1 className="t-prompt">{prompt.text}</h1>
        <div className="t-scope round-scope">{prompt.scope}</div>
      </section>
      <div className="stage-timer">
        <TimerLine
          phase={phase}
          endsAt={(phase === 'countdown' ? current?.startsAt : current?.deadlineAt) ?? 0}
          durationMs={game.config.roundMs}
          now={actions.serverNow}
        />
      </div>
    </>
  );
}

/** "A, B or C" */
const either = (options: readonly string[]) =>
  options.length > 1 ? `${options.slice(0, -1).join(', ')} or ${options.at(-1)}` : options.join('');

/**
 * Exact copy from PLAN.md 1.5, 1.6 and 1.11. Each message is one keyed element, never loose text beside elements:
 * translators move text nodes, and React then fails to remove them ("removeChild … is not a child of this node").
 */
function message({ game, actions }: Props): StatusLineProps {
  if (game.phase === 'closing') return { children: 'Clock closed. Settling…', tone: 'note' };
  if (game.net === 'retrying') return { children: 'Connection lost. Retrying…', tone: 'error' };
  const { feedback } = game;
  switch (feedback.kind) {
    case 'none':
      return {};
    case 'checking':
      return feedback.slow ? { children: 'Checking…' } : {};
    case 'unknown':
      return {
        tone: 'note',
        children: (
          <span key="unknown">
            <Quoted>{feedback.text}</Quoted> is not on this sheet. Try another.
          </span>
        ),
      };
    case 'close':
      return {
        tone: 'note',
        children: (
          <span key="close">
            Close. Check the spelling of <Quoted>{feedback.text}</Quoted>.
          </span>
        ),
      };
    case 'suggest': {
      const { display } = feedback.suggestion;
      // One line under the strip: a long name leaves no room to say what the button says anyway.
      const long = display.length > 30;
      return {
        tone: 'note',
        children: (
          <span key="suggest">
            Did you mean <strong>{display}</strong>?{' '}
            <span className={long ? 'visually-hidden' : 'only-keys'}>Press Enter to confirm, or keep typing.</span>
          </span>
        ),
        short: (
          <span key="suggest">
            Did you mean <strong>{display}</strong>?
          </span>
        ),
        actions: (
          <KeycapButton size="sm" keycap="enter" onClick={() => actions.submit()}>
            Confirm
          </KeycapButton>
        ),
      };
    }
    case 'ambiguous':
      // A surname that several people on the list share.
      if (feedback.options.length === 0)
        return {
          tone: 'note',
          children: (
            <span key="surname">
              Which <Quoted>{feedback.text}</Quoted>? Add a first name.
            </span>
          ),
        };
      return {
        tone: 'note',
        // The options are printed once, on the chips. Screen readers get the whole sentence.
        children: (
          <span key="ambiguous">
            <span className="visually-hidden">
              “{feedback.text}” could be {either(feedback.options)}. Type the one you mean.
            </span>
            <span className="q-status__long" aria-hidden="true">
              Which <Quoted>{feedback.text}</Quoted> do you mean?
            </span>
            <span className="q-status__brief" aria-hidden="true">
              Which one?
            </span>
          </span>
        ),
        actions: feedback.options.map((option) => (
          <Chip key={option} onClick={() => actions.submitOption(option)}>
            <OptionText>{option}</OptionText>
          </Chip>
        )),
        actionsAt: 'below',
        optionsKey: feedback.options.join('|'),
      };
    case 'locked':
      return { tone: 'note', children: 'No more tries for this prompt. The clock is still running.' };
  }
}

/** Follows the strip in the document, so Tab goes from the input to Confirm or the chips. */
export function RoundStatus({ game, actions }: Props) {
  // The Stage puts the system banner in this row; one message at a time.
  const banner = game.net === 'down' || game.offline || game.error === 'rate';
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc works from the Confirm button too.
    <div
      className="stage-status"
      hidden={banner}
      onKeyDown={(e) => {
        if (game.feedback.kind !== 'suggest') return;
        if (e.key === 'Escape') actions.dismiss();
        // The way back from Confirm: past the strip's own key, to the box.
        if (e.key !== 'Tab' || !e.shiftKey) return;
        const box = document.querySelector<HTMLElement>('.stage-strip input');
        if (!box) return;
        e.preventDefault();
        box.focus();
      }}
    >
      <StatusLine id={STATUS_ID} {...(banner ? {} : message({ game, actions }))} />
    </div>
  );
}
