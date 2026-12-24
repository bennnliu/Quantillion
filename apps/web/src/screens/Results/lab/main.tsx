/** Dev server page only, for long answer lists; every other state is at /?state=…
 * /src/screens/Results/lab/index.html?state=results-returning&data=1 (&many=1200 pads the sheet). */
import '../../../styles/index.css';
import { TIERS } from '@quantillion/shared';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { type GameActions, useGame } from '../../../state';
import { labOptions } from '../../../state/lab';
import { Stage } from '../../Stage';

const params = new URLSearchParams(location.search);
if (!params.has('state')) params.set('state', 'results-returning');
const options = labOptions(params.toString());
const many = Number(params.get('many') ?? 0);

/** The demo sheets are short: fill one up to the size of the largest real list. */
function padded(actions: GameActions): GameActions {
  return new Proxy(actions, {
    get(target, key) {
      if (key !== 'loadSheet') return Reflect.get(target, key);
      return async (round: number) => {
        const sheet = await target.loadSheet(round);
        const extra = Math.max(0, many - sheet.answers.length);
        const answers = [
          ...sheet.answers,
          ...Array.from({ length: extra }, (_, i) => ({
            display: `Åccepted answer ${i + 1}`,
            tier: 'veryrare' as const,
            profit: TIERS.veryrare.profit,
            ...(sheet.total === null ? {} : { count: i % 7 }),
          })),
        ].sort((a, b) => b.profit - a.profit);
        return {
          ...sheet,
          answers,
          tierCounts: { ...sheet.tierCounts, veryrare: sheet.tierCounts.veryrare + extra },
        };
      };
    },
  });
}

function Lab() {
  const { game, actions } = useGame(options);
  const [padding] = useState(() => (many ? padded(actions) : actions));
  return <Stage game={game} actions={padding} />;
}

createRoot(document.getElementById('root')!).render(<Lab />);
