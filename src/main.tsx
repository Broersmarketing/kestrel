import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import { App } from './App';
import { applyTheme } from './store';

// Put the stored theme and palette on <html> before React renders anything, so the first paint
// already has the right colours. The running sync is started (and owned) by the app's services.
applyTheme()();

const container = document.getElementById('root');
if (!container) throw new Error('Kestrel could not start: the #root element is missing.');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
