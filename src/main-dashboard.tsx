import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Dashboard } from './dashboard/Dashboard';
import { I18nProvider } from './i18n/I18nProvider';
import './styles/tokens.css';
import './styles/base.css';
import './styles/dashboard.css';

const mode = (document.body.dataset.mode as 'engineering' | 'qa' | 'benchmark') ?? 'engineering';
const container = document.getElementById('root');
if (!container) throw new Error('Root element missing');
createRoot(container).render(
  <StrictMode>
    <I18nProvider>
      <Dashboard mode={mode} />
    </I18nProvider>
  </StrictMode>,
);
