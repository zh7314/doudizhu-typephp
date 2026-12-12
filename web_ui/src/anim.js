// 轻量补间动画管理器
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

export class Animator {
  constructor() {
    this.items = [];
  }

  /**
   * 对 Object3D 的 position / rotation / scale 做补间
   * opts: { duration, delay, ease, arc, onComplete, rotateTo }
   */
  add(target, to, opts = {}) {
    const {
      duration = 420,
      delay = 0,
      ease = easeOutCubic,
      arc = 0,
      onComplete = null,
    } = opts;

    // 同一目标上的旧动画直接覆盖（避免抖动）
    this.items = this.items.filter((it) => it.target !== target);

    const from = target.position.clone();
    const fromRot = target.rotation.clone();
    const fromScale = target.scale.clone();

    this.items.push({
      target,
      from,
      fromRot,
      fromScale,
      to: { x: to.x ?? from.x, y: to.y ?? from.y, z: to.z ?? from.z },
      toRot: {
        x: opts.rotateTo?.x ?? fromRot.x,
        y: opts.rotateTo?.y ?? fromRot.y,
        z: opts.rotateTo?.z ?? fromRot.z,
      },
      toScale: opts.scale ? { x: opts.scale, y: opts.scale, z: opts.scale } : fromScale.clone(),
      t: 0,
      duration: Math.max(0.001, duration / 1000),
      delay: Math.max(0, delay / 1000),
      ease,
      arc,
      onComplete,
      started: false,
    });
    return this;
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (it.delay > 0) {
        it.delay -= dt;
        continue;
      }
      it.t = Math.min(1, it.t + dt / it.duration);
      const k = it.ease(it.t);
      const arc = Math.sin(it.t * Math.PI) * it.arc;

      it.target.position.set(
        it.from.x + (it.to.x - it.from.x) * k,
        it.from.y + (it.to.y - it.from.y) * k + arc,
        it.from.z + (it.to.z - it.from.z) * k
      );
      it.target.rotation.set(
        it.fromRot.x + (it.toRot.x - it.fromRot.x) * k,
        it.fromRot.y + (it.toRot.y - it.fromRot.y) * k,
        it.fromRot.z + (it.toRot.z - it.fromRot.z) * k
      );
      const s = it.toScale;
      it.target.scale.set(
        it.fromScale.x + (s.x - it.fromScale.x) * k,
        it.fromScale.y + (s.y - it.fromScale.y) * k,
        it.fromScale.z + (s.z - it.fromScale.z) * k
      );

      if (it.t >= 1) {
        this.items.splice(i, 1);
        if (it.onComplete) it.onComplete(it.target);
      }
    }
  }
}

export const wait = (ms) => new Promise((res) => setTimeout(res, ms));
