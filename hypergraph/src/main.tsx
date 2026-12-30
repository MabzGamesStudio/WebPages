import { StrictMode } from 'react';
import '../../shared/safeScreenSpace.js';
import '../../shared/faviconFallback.js';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { installDevTools } from './app/devTools';
import './styles/main.scss';

if (import.meta.env.DEV) installDevTools();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
