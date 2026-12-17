/**
 * A damped spring, stepped exactly: where a value pulled toward a target is
 * after `dt` seconds, whatever `dt` is. A motion that is given a new target
 * mid-flight keeps its speed, so it bends toward the new target without a jump.
 */

/**
 * @typedef {object} Motion
 * @property {number} x where the value is
 * @property {number} v how fast it is moving, per second
 */

/**
 * @typedef {object} Feel
 * @property {number} response seconds for one swing of the spring with no damping: lower is quicker
 * @property {number} damping the damping ratio: 1 arrives without passing the target, below 1 passes it and returns
 */

/**
 * @param {Motion} motion
 * @param {number} target
 * @param {number} dt seconds
 * @param {Feel} feel
 * @returns {Motion}
 */
export function step(motion, target, dt, feel) {
  const w = (2 * Math.PI) / feel.response;
  const z = feel.damping;
  const y0 = motion.x - target;
  const v0 = motion.v;
  let y;
  let v;
  if (z < 1) {
    const wd = w * Math.sqrt(1 - z * z);
    const a = z * w;
    const b = (v0 + a * y0) / wd;
    const decay = Math.exp(-a * dt);
    const cos = Math.cos(wd * dt);
    const sin = Math.sin(wd * dt);
    y = decay * (y0 * cos + b * sin);
    v = decay * ((b * wd - a * y0) * cos - (y0 * wd + a * b) * sin);
  } else if (z === 1) {
    const b = v0 + w * y0;
    const decay = Math.exp(-w * dt);
    y = (y0 + b * dt) * decay;
    v = (b - w * (y0 + b * dt)) * decay;
  } else {
    const spread = w * Math.sqrt(z * z - 1);
    const r1 = -z * w + spread;
    const r2 = -z * w - spread;
    const c1 = (v0 - r2 * y0) / (r1 - r2);
    const c2 = y0 - c1;
    const e1 = Math.exp(r1 * dt);
    const e2 = Math.exp(r2 * dt);
    y = c1 * e1 + c2 * e2;
    v = c1 * r1 * e1 + c2 * r2 * e2;
  }
  return { x: target + y, v };
}

/**
 * Has the motion arrived, near enough that the eye cannot tell?
 *
 * @param {Motion} motion
 * @param {number} target
 * @param {{within?: number, slow?: number}} [limits]
 */
export function arrived(motion, target, { within = 0.0005, slow = 0.002 } = {}) {
  return Math.abs(motion.x - target) < within && Math.abs(motion.v) < slow;
}
