import { formatMoney, MAX_PROFIT_PER_ROUND, RANKS, rankFor } from '@quantillion/shared';
import { useEffect, useRef, useState } from 'react';
import './results.css';
import { type GameActions, type GameState, percentHigherThan } from '../../state';
import { usePrefersReducedMotion } from '../../ui';
import { Credits } from '../Credits';
import { useStageLayout } from '../Stage/layout';
import { AnswersDialog } from './AnswersDialog';
import { ResultActions } from './ResultActions';
import { RoundsTable } from './RoundsTable';
import { useCountUp } from './useCountUp';

export interface ResultsProps {
  game: GameState;
  actions: GameActions;
}

/** The finished sheet: score, actions and the schedule of answers, around the Stage's skyline. */
export function Results({ game, actions }: ResultsProps) {
  const { run } = game;
  const heading = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const { layout } = useStageLayout();
  const reducedMotion = usePrefersReducedMotion();
  const runId = run?.runId;

  // biome-ignore lint/correctness/useExhaustiveDependencies: every newly shown run is read from its heading.
  useEffect(() => {
    setOpen(null);
    heading.current?.focus({ preventScroll: true });
  }, [runId]);

  // Counting is for the moment a sheet is finished, not for looking at it again.
  const shown = useCountUp(run?.total ?? 0, !game.alreadyPlayed && !reducedMotion);

  if (!run) return null;
  const practice = run.mode === 'practice';
  const rank = rankFor(run.total);
  const { percentile } = run;
  const next = RANKS.find((r) => r.min > run.total);

  const score = (
    <div className="results__score">
      <h1 className="t-kicker" id="results-heading" ref={heading} tabIndex={-1}>
        {practice ? 'Practice sheet' : `Sheet No. ${run.sheetNo ?? 1}`} · Complete
      </h1>
      <p className="results__total">
        <span className="visually-hidden">{formatMoney(run.total)} </span>
        <span className="t-total results__number" aria-hidden="true" data-final={formatMoney(run.total)}>
          {formatMoney(shown)}
        </span>
        <span className="results__unit">
          <b>profit</b>
          <span className="visually-hidden">, </span>
          <span>out of {formatMoney(run.rounds.length * MAX_PROFIT_PER_ROUND)}</span>
        </span>
      </p>
      <h2 className="results__rank">{rank.name}</h2>
      <p className="t-verdict">{rank.line}</p>
      {next ? (
        <p className="t-scope results__note">
          <b>{formatMoney(next.min - run.total)}</b> more to reach {next.name}
        </p>
      ) : null}
      {percentile ? (
        <p className="t-scope results__note">
          Higher than <b>{percentHigherThan(percentile)}%</b> of {percentile.sample.toLocaleString('en-US')} players
          today.
        </p>
      ) : null}
      {practice ? (
        <p className="t-scope results__note">Practice does not count toward today’s result.</p>
      ) : game.alreadyPlayed && !game.newDay ? (
        <p className="t-scope results__note">You have finished today’s sheet.</p>
      ) : null}
    </div>
  );
  const act = <ResultActions key={run.runId} game={game} actions={actions} heading={heading} />;
  const table = (
    <div className="results__table">
      <RoundsTable rounds={run.rounds} onOpen={setOpen} />
    </div>
  );

  // The Stage draws the skyline between its two slots. A wide sheet has room for everything above the drawing.
  return (
    <>
      {layout === 'wide' ? (
        <section className="stage-summary results results--wide" aria-labelledby="results-heading">
          {score}
          {act}
          {table}
        </section>
      ) : (
        <>
          <section className="stage-summary results" aria-labelledby="results-heading">
            {score}
          </section>
          <section className="stage-schedule results" aria-label="Your answers">
            {act}
            {table}
            <footer className="results__credits">
              <Credits />
            </footer>
          </section>
        </>
      )}
      {open === null ? null : (
        <AnswersDialog
          prompt={run.rounds[open]?.prompt ?? null}
          load={() => actions.loadSheet(open)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
