import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Launcher } from './Launcher';
import '../sidepanel/style.css';
import './style.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Launcher root element #root is missing');
}

createRoot(container).render(
  <StrictMode>
    <Launcher />
  </StrictMode>,
);
