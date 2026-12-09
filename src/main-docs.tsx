import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Docs } from './docs/Docs';
import './styles/tokens.css';
import './styles/base.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root element missing');
createRoot(container).render(
  <StrictMode>
    <Docs />
  </StrictMode>,
);
