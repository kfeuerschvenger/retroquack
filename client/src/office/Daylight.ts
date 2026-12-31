/**
 * The light that the windows let in: the view behind each frame, the beam that falls on the floor, the dust in it and the lean of every shadow. An event of the red button turns it off, and the blackout turns the view to night.
 */
import { DAYLIGHT, WALL_HEIGHT, WALL_PROPS, type ChaosEvent } from '@retroquack/shared';
import Phaser from 'phaser';
import { beamStrength } from './clouds.ts';
import { NightLights } from './NightLights.ts';
import { lightShadows } from './shadows.ts';
import { createTexture, daylightTexture } from './textures.ts';
import { WindowView } from './WindowView.ts';

/** The size of the patch of daylight that each window throws. */
const BEAM_SIZE = { width: 230, height: 208 };
/** Over the floor, the marks, the disco tiles and the vote zones, and under every shadow, so that a shadow is as dark inside a beam as outside it. */
const BEAM_DEPTH = 0.9;
/** The depth of the dust over everything but the names and the bubbles. */
const DUST_DEPTH = 901;
/** How opaque a speck of dust is at the brightest moment of its life. */
const DUST_PEAK_ALPHA = 0.7;
/** The events under which no daylight comes in. */
const SUNLESS: ReadonlySet<ChaosEvent | null> = new Set(['blackout', 'disco']);

function addDust(scene: Phaser.Scene, left: number): Phaser.GameObjects.Particles.ParticleEmitter {
  return scene.add
    .particles(left, 0, 'dust', {
      x: { min: 16, max: 176 },
      y: { min: 100, max: 280 },
      lifespan: { min: 4000, max: 7000 },
      speedX: { min: 1, max: 6 },
      speedY: { min: -4, max: 3 },
      alpha: { onEmit: () => 0, onUpdate: (_p: unknown, _k: unknown, t: number) => Math.sin(t * Math.PI) * DUST_PEAK_ALPHA },
      frequency: 260,
    })
    .setDepth(DUST_DEPTH);
}

export class Daylight {
  private readonly scene: Phaser.Scene;
  private readonly views: WindowView[];
  private readonly lights: NightLights[];
  private readonly beams: Phaser.GameObjects.Image[];
  private readonly dust: Phaser.GameObjects.Particles.ParticleEmitter[];
  private event: ChaosEvent | null = null;
  private still: boolean;

  constructor(scene: Phaser.Scene, reducedMotion: boolean) {
    this.scene = scene;
    this.still = reducedMotion;
    const windows = WALL_PROPS.filter((prop) => prop.sprite === 'window');
    this.views = windows.map((at, side) => new WindowView(scene, at, side));
    this.lights = windows.map((at, side) => new NightLights(scene, at, side));
    const beam = daylightTexture(scene, BEAM_SIZE.width, BEAM_SIZE.height);
    this.beams = DAYLIGHT.map((x) => scene.add.image(x, WALL_HEIGHT, beam).setOrigin(0).setDepth(BEAM_DEPTH).setBlendMode(Phaser.BlendModes.ADD));
    const speck = createTexture(scene, 'dust', 1, 1);
    speck.context.fillStyle = '#fff6d8';
    speck.context.fillRect(0, 0, 1, 1);
    speck.refresh();
    this.dust = DAYLIGHT.map((x) => addDust(scene, x).setVisible(!reducedMotion));
    // After the update of the scene, so that everybody is where this frame draws them.
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, this.cover, this);
  }

  /** Puts the light as the running event of the red button has it, or as on any day without one. It can be called on every frame. */
  during(event: ChaosEvent | null): void {
    if (event === this.event) {return;}
    this.event = event;
    const night = this.night;
    for (const view of this.views) {view.setNight(night);}
    for (const lights of this.lights) {lights.show(night);}
    for (const beam of this.beams) {beam.setVisible(this.sunny);}
    lightShadows(this.scene, this.sunny);
    this.showDust();
  }

  /** Moves the clouds to a time of the server and dims each beam as they pass. With reduced motion both stay still. */
  tick(time: number, reducedMotion: boolean): void {
    for (const [side, view] of this.views.entries()) {
      view.drift(time, reducedMotion);
      const strength = beamStrength(side, time, reducedMotion);
      const beam = this.beams[side];
      if (beam.alpha !== strength) {beam.setAlpha(strength);}
    }
    if (reducedMotion === this.still) {return;}
    this.still = reducedMotion;
    this.showDust();
  }

  private get night(): boolean {
    return this.event === 'blackout';
  }

  private get sunny(): boolean {
    return !SUNLESS.has(this.event);
  }

  private showDust(): void {
    for (const emitter of this.dust) {emitter.setVisible(this.sunny && !this.still);}
  }

  private cover(): void {
    if (!this.night) {return;}
    for (const lights of this.lights) {lights.cover(this.scene.children.list);}
  }
}
