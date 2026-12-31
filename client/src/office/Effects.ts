/**
 * The particles of the office, drawn with one emitter for each layer, shared by everything. It is the only place that touches the particles of Phaser for them: whoever wants an effect names a burst of `particleKinds.ts` and a point.
 */
import Phaser from 'phaser';
import { reducedMotion, subscribeMotion } from '../net/motionSetting.ts';
import { BURSTS, type Burst, type Layer, type Pose, type Speck } from './particleKinds.ts';

/** The most particles alive in the office, and the most feathers among them. Phaser only caps one emitter, so the room is counted here. */
const MAX_PARTICLES = 150;
const MAX_FEATHERS = 12;

/** The sheet and the depth of each layer. What a throw flings is in front of people, as what falls is. Dust and resting feathers lie over the shadows and under everybody, so they never cross a face. A falling feather is in front of people and under their names. */
const LAYERS: Record<Layer, { texture: string; depth: number; feathers: boolean }> = {
  dust: { texture: 'puffs', depth: 1.5, feathers: false },
  restingFeather: { texture: 'feathers', depth: 1.6, feathers: true },
  fallingFeather: { texture: 'feathers', depth: 943, feathers: true },
  juice: { texture: 'juice-drops', depth: 943, feathers: false },
  scraps: { texture: 'paper-bits', depth: 943, feathers: false },
};

type Particle = Phaser.GameObjects.Particles.Particle;

/** What a live particle is, and where it was born. The pose is filled again on each frame. */
interface Life {
  speck: Speck;
  x: number;
  y: number;
  pose: Pose;
}

const EFFECTS = new WeakMap<Phaser.Scene, Effects>();

export class Effects {
  private readonly emitters: Record<Layer, Phaser.GameObjects.Particles.ParticleEmitter>;
  private readonly all: readonly Phaser.GameObjects.Particles.ParticleEmitter[];
  /** Particles are reused, and so is what is kept of each one. */
  private readonly lives = new WeakMap<Particle, Life>();
  /** The speck of the particle that is being born. */
  private born: Speck = BURSTS.scuff[0];
  private reduced = reducedMotion();

  constructor(scene: Phaser.Scene) {
    this.emitters = {
      dust: this.emitterOf(scene, 'dust'),
      restingFeather: this.emitterOf(scene, 'restingFeather'),
      fallingFeather: this.emitterOf(scene, 'fallingFeather'),
      juice: this.emitterOf(scene, 'juice'),
      scraps: this.emitterOf(scene, 'scraps'),
    };
    this.all = Object.values(this.emitters);
    const unfollow = subscribeMotion(() => this.follow(reducedMotion()));
    const { SHUTDOWN, DESTROY } = Phaser.Scenes.Events;
    // A scene that starts again makes new emitters, since Phaser destroys these.
    const close = (): void => {
      unfollow();
      EFFECTS.delete(scene);
      scene.events.off(SHUTDOWN, close);
      scene.events.off(DESTROY, close);
    };
    scene.events.once(SHUTDOWN, close);
    scene.events.once(DESTROY, close);
  }

  /** Bursts at a point of the floor. With reduced motion there are no particles. A hidden tab gets none either, or all of them would show at once on the way back. */
  explode(burst: Burst, x: number, y: number): void {
    if (this.reduced || document.hidden) {return;}
    for (const speck of BURSTS[burst]) {
      if (this.fits(speck)) {this.spawn(speck, x, y);}
    }
  }

  private fits({ layer }: Speck): boolean {
    const { restingFeather, fallingFeather } = this.emitters;
    if (LAYERS[layer].feathers && restingFeather.getAliveParticleCount() + fallingFeather.getAliveParticleCount() >= MAX_FEATHERS) {return false;}
    let alive = 0;
    for (const emitter of this.all) {alive += emitter.getAliveParticleCount();}
    return alive < MAX_PARTICLES;
  }

  private spawn(speck: Speck, x: number, y: number): void {
    this.born = speck;
    this.emitters[speck.layer].explode(1, x, y);
  }

  private follow(reduced: boolean): void {
    this.reduced = reduced;
    if (!reduced) {return;}
    for (const emitter of this.all) {
      // Phaser uses a particle again by adding to its place, and killing all of them, unlike a natural death, leaves it where it was.
      emitter.forEachAlive((particle) => particle.setPosition(), this);
      emitter.killAll();
    }
  }

  private emitterOf(scene: Phaser.Scene, layer: Layer): Phaser.GameObjects.Particles.ParticleEmitter {
    const { texture, depth } = LAYERS[layer];
    const frames = scene.textures.get(texture);
    /** Sets what a particle shows at a share of its life. */
    const show = (particle: Particle, life: Life, share: number): void => {
      life.speck.pose(share, life.pose);
      particle.frame = frames.get(life.pose.frame);
      particle.alpha = life.pose.alpha;
    };
    const emitter = scene.add.particles(0, 0, texture, {
      emitting: false,
      // Phaser asks for the lifespan of a particle once it has its place and before anything else is drawn of it.
      lifespan: {
        onEmit: (particle?: Particle) => {
          if (!particle) {return this.born.lifespan;}
          const life = this.lives.get(particle) ?? { speck: this.born, x: 0, y: 0, pose: { frame: 0, dx: 0, dy: 0, alpha: 1 } };
          this.lives.set(particle, life);
          life.speck = this.born;
          life.x = particle.x;
          life.y = particle.y;
          show(particle, life, 0);
          particle.x += life.pose.dx;
          particle.y += life.pose.dy;
          return life.speck.lifespan;
        },
      },
      // Phaser updates the x of a particle first, so the pose of the frame is worked out here for the rest.
      x: {
        onEmit: () => 0,
        onUpdate: (particle: Particle, _key: string, share: number, value: number) => {
          const life = this.lives.get(particle);
          if (!life) {return value;}
          show(particle, life, share);
          return life.x + life.pose.dx;
        },
      },
      y: {
        onEmit: () => 0,
        onUpdate: (particle: Particle, _key: string, _share: number, value: number) => {
          const life = this.lives.get(particle);
          return life ? life.y + life.pose.dy : value;
        },
      },
      alpha: { onEmit: (particle?: Particle) => (particle && this.lives.get(particle)?.pose.alpha) ?? 1, onUpdate: (particle: Particle) => this.lives.get(particle)?.pose.alpha ?? 1 },
      // Where a falling feather dies, it lies down. It is the same feather, so the caps have already counted it.
      deathCallback: (particle: Particle) => {
        const life = this.lives.get(particle);
        if (life?.speck.next) {this.spawn(life.speck.next, particle.x, life.y);}
      },
    });
    return emitter.setDepth(depth);
  }
}

/** The effects of a scene, which are made the first time that they are asked for. */
export function effectsOf(scene: Phaser.Scene): Effects {
  let effects = EFFECTS.get(scene);
  if (!effects) {
    effects = new Effects(scene);
    EFFECTS.set(scene, effects);
  }
  return effects;
}
