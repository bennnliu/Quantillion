import { formatMoney, type RoundView } from '@quantillion/shared';
import { type Column, DataTable, KeycapButton } from '../../ui';
import { TierName } from './TierName';

const labelOf = (r: RoundView) => r.prompt?.label ?? `Prompt ${r.index + 1}`;
const tierOf = (r: RoundView) => r.result?.tier ?? 'none';

export function RoundsTable({ rounds, onOpen }: { rounds: readonly RoundView[]; onOpen: (round: number) => void }) {
  const columns: Column<RoundView>[] = [
    { key: 'n', header: '#', width: 'var(--n-w)', cell: (r) => <span className="results-dim">{r.index + 1}</span> },
    { key: 'prompt', header: 'Prompt', hideOnPhone: true, rowHeader: true, cell: labelOf },
    {
      key: 'answer',
      header: 'Your answer',
      width: 'var(--answer-w)',
      cell: (r) =>
        r.result?.answer ? (
          <span className="results-answer" title={r.result.answer.display}>
            {r.result.answer.display}
          </span>
        ) : (
          <span className="results-dim">No answer</span>
        ),
      phoneNote: (r) => (
        <>
          <span className="results-note__label">{labelOf(r)}</span>
          <TierName tier={tierOf(r)} size={18} />
        </>
      ),
    },
    {
      key: 'tier',
      header: 'Tier',
      hideOnPhone: true,
      width: 'var(--tier-w)',
      cell: (r) => <TierName tier={tierOf(r)} />,
    },
    {
      key: 'profit',
      header: 'Profit',
      align: 'right',
      width: '64px',
      cell: (r) => <b className="results-profit">{formatMoney(r.result?.profit ?? 0)}</b>,
    },
    {
      key: 'all',
      header: 'All answers',
      headerHidden: true,
      align: 'right',
      cell: (r) => (
        <KeycapButton
          variant="quiet"
          size="sm"
          className="results-view"
          aria-label={`View all answers: ${labelOf(r)}`}
          onClick={() => onOpen(r.index)}
        >
          View all<span className="results-view__more"> answers</span>
        </KeycapButton>
      ),
      width: 'var(--view-w)',
    },
  ];
  return <DataTable caption="Your seven answers" dense columns={columns} rows={rounds} rowKey={(r) => r.index} />;
}
