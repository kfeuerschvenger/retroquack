import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/pixelify-sans';
import '@fontsource/patrick-hand';
import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './index.css';
import { watchStaleChunks } from './net/staleChunks.ts';
import { gongSound, unlockOnGesture } from './sound/gongSound.ts';

watchStaleChunks();
// The listeners are there before the entry screen, whose first click or key lets the browser play sound.
unlockOnGesture(gongSound, document);

const container = document.getElementById('root');
if (!container) {
  throw new Error('The page has no element with the id "root"');
}

createRoot(container).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>,
);
