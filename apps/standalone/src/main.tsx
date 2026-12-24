import './shims';
import '../../web/src/styles/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHttpTransport } from '../../web/src/api/transport';
import { App } from '../../web/src/App';
import { createLocalFetch } from './api';

const options = { transport: createHttpTransport({ fetch: createLocalFetch() }) };

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(
  <StrictMode>
    <App standalone options={options} />
  </StrictMode>,
);
