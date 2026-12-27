import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import './ui/styles/base.css';
import './ui/styles/board.css';
import './ui/styles/screens.css';
import { catchLoginReply } from './ui/lib/login';
import { applyTheme } from './ui/lib/prefs';

applyTheme();
catchLoginReply();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
