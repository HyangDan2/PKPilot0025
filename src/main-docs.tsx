import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Docs } from './docs/Docs';
import { I18nProvider } from './i18n/I18nProvider';
import './styles/tokens.css';
import './styles/base.css';
import './styles/docs.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root element missing');
createRoot(container).render(
  <StrictMode>
    <I18nProvider>
      <Docs />
    </I18nProvider>
  </StrictMode>,
);
