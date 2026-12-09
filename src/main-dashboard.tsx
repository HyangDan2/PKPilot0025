import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Dashboard } from './dashboard/Dashboard';
import './styles/tokens.css';
import './styles/base.css';

const mode = (document.body.dataset.mode as 'engineering' | 'qa' | 'benchmark') ?? 'engineering';
const container = document.getElementById('root');
if (!container) throw new Error('Root element missing');
createRoot(container).render(
  <StrictMode>
    <Dashboard mode={mode} />
  </StrictMode>,
);
