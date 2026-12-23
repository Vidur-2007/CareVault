import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import './ui/styles/index.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
// The v2 app: contract v2 through createServicesV2() (src/ui/app/providers/ServicesProvider.tsx).
import { App } from './ui/app/App';
import { ServerWaking } from './ui/components/ServerWaking';
import { serverAnswers } from './ui/components/serverWake';
import { applyTextSize, loadTextSize } from './ui/lib/display';
import { startOffline } from './ui/lib/offline';

// registerSW keeps the app up to date; startOffline tries a failed install again (src/ui/lib/offline.ts).
const offline = import.meta.env.PROD ? startOffline() : null;
registerSW({
  immediate: true,
  onRegisteredSW: (_url, registration) => offline?.adopt(registration),
  onRegisterError: () => offline?.adopt(undefined),
});

// The chosen text size applies before the first paint (Settings › Display).
applyTextSize(loadTextSize());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* The demo with sample data in the browser has no server to wait for. */}
    {import.meta.env.VITE_USE_MOCK !== 'true' && <ServerWaking check={serverAnswers} />}
    <App />
  </StrictMode>,
);
