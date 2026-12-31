import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/pixelify-sans';
import '@fontsource/patrick-hand';
import '@fontsource/vt323';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './index.css';
import { watchMotion } from './net/motionSetting.ts';
import { watchStaleChunks } from './net/staleChunks.ts';
import { gongSound, unlockOnGesture } from './sound/gongSound.ts';
import { MotionRoot } from './ui/MotionRoot.tsx';
import { watchPressedKeys } from './ui/pressedKeys.ts';

watchStaleChunks();
watchMotion(document.documentElement);
watchPressedKeys(document);
// The listeners are there before the entry screen, whose first click or key lets the browser play sound.
unlockOnGesture(gongSound, document);

const container = document.getElementById('root');
if (!container) {
  throw new Error('The page has no element with the id "root"');
}

createRoot(container).render(
  <StrictMode>
    <MotionRoot>
      <App />
    </MotionRoot>
  </StrictMode>,
);
