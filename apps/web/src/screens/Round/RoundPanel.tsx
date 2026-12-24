import { type GameActions, type GameState, promptOf } from '../../state';
import { Chip, KeycapButton, Quoted, StatusLine, type StatusLineProps, TimerLine } from '../../ui';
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
  if (!prompt) return null;
  const phase = game.phase === 'countdown' ? 'countdown' : game.phase === 'closing' ? 'closed' : 'running';
  return (
    <>
      <section
        className="stage-lead round-lead"
        key={game.round}
        data-long={prompt.text.length > 55 || prompt.text.length + prompt.scope.length > 165 || undefined}
        aria-label={`Prompt ${game.round + 1}`}
      >
        <p className="t-kicker round-kicker">{prompt.category}</p>
        <h1 className="t-prompt">{prompt.text}</h1>
        <p className="t-scope round-scope">{prompt.scope}</p>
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
      return {
        tone: 'note',
        children: (
          <span key="suggest">
            Did you mean <strong>{display}</strong>? Press Enter to confirm, or keep typing.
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
      return {
        tone: 'note',
        // The options are printed once, on the chips. Screen readers get the whole sentence.
        children: (
          <span key="ambiguous">
            <span className="visually-hidden">
              “{feedback.text}” could be {either(feedback.options)}. Type the one you mean.
            </span>
            <span aria-hidden="true">
              Which <Quoted>{feedback.text}</Quoted> do you mean?
            </span>
          </span>
        ),
        actions: feedback.options.map((option) => (
          <Chip key={option} onClick={() => actions.submitOption(option)}>
            {option}
          </Chip>
        )),
        actionsAt: 'below',
      };
    case 'locked':
      return { tone: 'note', children: 'That is the order limit for this prompt. The clock is still running.' };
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
        if (e.key === 'Escape' && game.feedback.kind === 'suggest') actions.dismiss();
      }}
    >
      <StatusLine id={STATUS_ID} {...(banner ? {} : message({ game, actions }))} />
    </div>
  );
}
