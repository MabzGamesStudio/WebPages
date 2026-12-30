import { StrictMode } from 'react';
import '../../shared/safeScreenSpace.js';
import '../../shared/faviconFallback.js';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/app.scss';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
