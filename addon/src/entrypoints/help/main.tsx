import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// The panel's own styles come first: the pictures of the panel in this guide
// are built from the same classes, so they look like the real thing.
import '../sidepanel/style.css';
import './help.css';
import { Help } from './Help';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Help />
  </StrictMode>,
);
