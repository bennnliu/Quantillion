import {
  dayLabel,
  formatMoney,
  type PromptPublic,
  SCORING_TIER_IDS,
  type ScoringTierId,
  type SheetAnswer,
  type SheetResponse,
  TIERS,
} from '@quantillion/shared';
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TierGlyph } from '../../art';
import { isBlank } from '../../state/blank';
import {
  Chip,
  type Column,
  DataTable,
  Dialog,
  KeycapButton,
  Quoted,
  SearchField,
  useIsPhone,
  useVisualViewport,
} from '../../ui';
import { filterAnswers, indexAnswers } from './filterAnswers';
import { TierName } from './TierName';

export const PAGE = 100;
/** Same order as the list: rarest first. */
const TIER_ORDER = [...SCORING_TIER_IDS].reverse();
const count = (n: number) => n.toLocaleString('en-US');

/** "30 Nov 2026" */
const listDate = (day: string) =>
  dayLabel(day)
    .slice(4)
    .replace(/[A-Z]{3}/, (month) => month[0] + month.slice(1).toLowerCase());

export interface AnswersDialogProps {
  prompt: PromptPublic | null;
  load: () => Promise<SheetResponse>;
  onClose: () => void;
}

export function AnswersDialog({ prompt, load, onClose }: AnswersDialogProps) {
  const [sheet, setSheet] = useState<SheetResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [tier, setTier] = useState<ScoringTierId | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const search = useRef<HTMLInputElement>(null);
  const showing = useRef<HTMLParagraphElement>(null);
  const phone = useIsPhone();

  // biome-ignore lint/correctness/useExhaustiveDependencies: the dialog is mounted for one prompt; attempt repeats the request.
  useEffect(() => {
    let live = true;
    setFailed(false);
    load().then(
      (s) => live && setSheet(s),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const index = useMemo(() => indexAnswers(sheet?.answers ?? []), [sheet]);
  // Typing stays instant; the list follows.
  const wanted = useDeferredValue(query);
  const found = useMemo(() => filterAnswers(index, wanted, tier), [index, wanted, tier]);
  const rows = useMemo(() => found.slice(0, limit), [found, limit]);
  const counted = sheet?.total != null;

  // In a low window, as with the keyboard of a phone open, title and filters leave no room for a single match.
  const { height, keyboard } = useVisualViewport();
  // biome-ignore lint/correctness/useExhaustiveDependencies: another window or other rows move the box again.
  useLayoutEffect(() => {
    const box = search.current;
    if (!keyboard || !box || isBlank(wanted) || document.activeElement !== box) return;
    const sheet = box.closest('.q-dialog__sheet');
    if (sheet) sheet.scrollTop += box.getBoundingClientRect().top - sheet.getBoundingClientRect().top - 8;
  }, [keyboard, height, wanted, rows]);

  const table = useMemo(() => {
    const columns: Column<SheetAnswer>[] = [
      {
        key: 'answer',
        header: 'Answer',
        rowHeader: true,
        cell: (a) => (
          <>
            <span className="results-answer">{a.display}</span>
            {a.yours ? <span className="results-yours">Yours</span> : null}
            {a.fact ? <span className="results-fact">{a.fact}</span> : null}
          </>
        ),
        phoneNote: (a) => (
          <>
            <TierName tier={a.tier} size={18} />
            {a.count === undefined ? null : <span className="results-dim">named by {count(a.count)}</span>}
          </>
        ),
      },
      { key: 'tier', header: 'Tier', hideOnPhone: true, width: '190px', cell: (a) => <TierName tier={a.tier} /> },
    ];
    if (counted)
      columns.push({
        key: 'count',
        header: 'Named by',
        align: 'right',
        hideOnPhone: true,
        width: '120px',
        cell: (a) => (a.count === undefined ? '' : count(a.count)),
      });
    columns.push({
      key: 'profit',
      header: 'Profit',
      align: 'right',
      width: '72px',
      cell: (a) => <b className="results-profit">{formatMoney(a.profit)}</b>,
    });
    return columns;
  }, [counted]);

  const pick = (next: ScoringTierId | null) => {
    setTier(next);
    setLimit(PAGE);
  };

  const more = () => {
    // The button is about to go: keep the keyboard where the reader is.
    if (limit + PAGE >= found.length) showing.current?.focus({ preventScroll: true });
    setLimit(limit + PAGE);
  };

  const total = sheet?.answers.length ?? 0;
  return (
    <Dialog
      open
      onClose={onClose}
      title={prompt?.text ?? 'All answers'}
      width="wide"
      // A phone would open its keyboard over the list.
      initialFocus={phone ? undefined : search}
      subtitle={
        <>
          {sheet ? `${count(total)} accepted answers` : 'Accepted answers'}
          {prompt ? (
            <>
              {' · '}
              <span className="results-nowrap">Answer list closed {listDate(prompt.asOf)}</span>
            </>
          ) : null}
          {' · '}
          <span className="results-nowrap">Tiers set by our editors</span>
        </>
      }
      toolbar={
        <div className="results-tools">
          <SearchField
            ref={search}
            label="Search answers"
            value={query}
            onChange={(v) => {
              setQuery(v);
              setLimit(PAGE);
            }}
          />
          {/* biome-ignore lint/a11y/useSemanticElements: a row of toggles, not a form. */}
          <div className="results-chips" role="group" aria-label="Filter by tier">
            <Chip selected={tier === null} count={sheet ? total : undefined} onClick={() => pick(null)}>
              ALL
            </Chip>
            {TIER_ORDER.map((id) => (
              <Chip
                key={id}
                selected={tier === id}
                count={sheet?.tierCounts[id]}
                disabled={!sheet?.tierCounts[id]}
                mark={<TierGlyph tier={id} size={18} />}
                onClick={() => pick(id)}
              >
                {TIERS[id].name}
              </Chip>
            ))}
          </div>
          {tier ? (
            <p className="t-caption">
              {TIERS[tier].name}, {formatMoney(TIERS[tier].profit)}. {TIERS[tier].line}
            </p>
          ) : null}
        </div>
      }
    >
      {sheet ? (
        <>
          <DataTable
            caption={`Accepted answers: ${prompt?.text ?? ''}`}
            dense
            columns={table}
            rows={rows}
            rowKey={(a) => a.display}
            highlight={(a) => a.yours === true}
            empty={
              !isBlank(wanted) ? (
                <>
                  No answer matches <Quoted>{wanted.trim()}</Quoted>.
                </>
              ) : (
                'No answers in this tier.'
              )
            }
          />
          <div className="results-more">
            <p className="t-caption" role="status" tabIndex={-1} ref={showing}>
              {found.length ? (
                `Showing ${count(rows.length)} of ${count(found.length)}`
              ) : (
                // The table says it to the eye; only a live region says it aloud.
                <span className="visually-hidden">
                  {!isBlank(wanted) ? `No answer matches ${wanted.trim()}.` : 'No answers in this tier.'}
                </span>
              )}
            </p>
            {rows.length < found.length ? (
              <KeycapButton onClick={more}>Show {Math.min(PAGE, found.length - rows.length)} more</KeycapButton>
            ) : null}
          </div>
        </>
      ) : failed ? (
        <div className="results-wait" role="alert">
          <p>Couldn’t load the answers.</p>
          <KeycapButton onClick={() => setAttempt(attempt + 1)}>Retry</KeycapButton>
        </div>
      ) : (
        <p className="results-wait" role="status">
          Loading answers…
        </p>
      )}
    </Dialog>
  );
}
