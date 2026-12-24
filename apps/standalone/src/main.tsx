import './shims';
import '../../web/src/styles/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHttpTransport } from '../../web/src/api/transport';
import { Stage } from '../../web/src/screens/Stage/Stage';
import type { GameOptions } from '../../web/src/state/controller';
import { useGame } from '../../web/src/state/useGame';
import { createLocalFetch } from './api';

const options: GameOptions = { transport: createHttpTransport({ fetch: createLocalFetch() }) };

// The web app's App, with our transport. App itself takes no options.
function App() {
  const { game, actions } = useGame(options);
  return <Stage game={game} actions={actions} />;
}

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
