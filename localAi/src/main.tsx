import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { captureGlobalErrors } from './lib/log';
import { initStore } from './lib/store';
import { restore } from './lib/generate';
import { applySafeScreen } from './lib/safeScreen';
import 'katex/dist/katex.min.css';
import './styles/main.scss';

captureGlobalErrors();
applySafeScreen();
void initStore().then(() => restore(true));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
