import Phaser from 'phaser';
import { useEffect, useRef } from 'react';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { reducedMotion, subscribeMotion } from '../net/motionSetting.ts';
import type { OfficeSession } from '../net/session.ts';
import { OfficeScene } from './OfficeScene.ts';

/**
 * Mounts the Phaser game. The canvas is sized in device pixels and scaled back with CSS, because a browser zoom or a display scale of 125% would otherwise stretch some pixels more than others.
 */
export function Office({ bridge, session, label }: Readonly<{ bridge: OfficeBridge; session: OfficeSession; label: string }>) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const parent = host.current;
    if (!parent) {
      return undefined;
    }
    const ratio = () => globalThis.devicePixelRatio || 1;
    const size = () => ({ width: Math.round(parent.clientWidth * ratio()), height: Math.round(parent.clientHeight * ratio()) });
    const scene = new OfficeScene(bridge, session, reducedMotion());
    const unfollow = subscribeMotion(() => scene.setReducedMotion(reducedMotion()));
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent,
      backgroundColor: '#163540',
      pixelArt: true,
      banner: false,
      audio: { noAudio: true },
      scale: { mode: Phaser.Scale.NONE, ...size(), zoom: 1 / ratio() },
      scene,
    });
    const observer = new ResizeObserver(() => {
      const { width, height } = size();
      if (!game.isBooted || width === 0 || height === 0) {return;}
      game.scale.setZoom(1 / ratio());
      game.scale.resize(width, height);
    });
    observer.observe(parent);
    return () => {
      unfollow();
      observer.disconnect();
      game.destroy(true);
    };
  }, [bridge, session]);

  return <div ref={host} role="img" aria-label={label} className="absolute inset-0 overflow-hidden" />;
}
