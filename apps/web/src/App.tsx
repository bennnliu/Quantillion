import { type ComponentType, lazy, Suspense } from 'react';
import { Stage } from './screens/Stage';
import { type GameOptions, useGame } from './state';

function Game({ options }: { options?: GameOptions }) {
  const { game, actions } = useGame(options);
  return <Stage game={game} actions={actions} />;
}

/** ?state=… puts the game into a named state (src/state/lab.ts). Development only: the branch is not in the build. */
const LabGame: ComponentType | null =
  import.meta.env.DEV && new URLSearchParams(location.search).has('state')
    ? lazy(async () => {
        const options = (await import('./state/lab')).labOptions(location.search);
        return { default: () => <Game options={options} /> };
      })
    : null;

export function App() {
  return LabGame ? (
    <Suspense>
      <LabGame />
    </Suspense>
  ) : (
    <Game />
  );
}
