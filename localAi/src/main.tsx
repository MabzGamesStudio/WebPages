import { StrictMode } from 'react';
import '../../shared/safeScreenSpace.js';
import '../../shared/faviconFallback.js';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { captureGlobalErrors } from './lib/log';
import { initStore } from './lib/store';
import 'katex/dist/katex.min.css';
import './styles/main.scss';

captureGlobalErrors();
void initStore();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
