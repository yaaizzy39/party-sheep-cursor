// Vectors, easing and the camera. x is to the right, y up and z towards the viewer.
export const TAU = Math.PI * 2;

export const vec = (x, y, z) => ({ x, y, z });
export const times = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
export const add = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
export const sub = (a, b) => add(a, b, -1);
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export const len = (a) => Math.sqrt(dot(a, a));
// Unit vector, or `otherwise` when there is no direction.
export const unit = (a, otherwise) => {
  const l = len(a);
  return l > 1e-6 ? times(a, 1 / l) : otherwise;
};

export const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));
export const mix = (a, b, k) => a + (b - a) * k;
export const between = (a, b, k) => add(times(a, 1 - k), b, k);
// 0 below `from`, 1 above `to` and a soft S in between.
export const smooth = (x, from, to) => {
  const k = clamp((x - from) / (to - from));
  return k * k * (3 - 2 * k);
};
// A point on the curve from a to b that is pulled towards m.
export const curve = (a, m, b, k) => between(between(a, m, k), between(m, b, k), k);

// The camera looks down on the scene a little. Distances do not change sizes.
const TILT = 0.42;
export const VIEW_Y = Math.sin(TILT);
export const VIEW_Z = Math.cos(TILT);
export const project = (a) => ({ x: a.x, y: a.z * VIEW_Y - a.y * VIEW_Z, depth: a.y * VIEW_Y + a.z * VIEW_Z });
// How far a direction points at the camera, from -1 to 1.
export const facing = (a) => a.y * VIEW_Y + a.z * VIEW_Z;

// The axes of something turned by roll, then pitch (forwards), then yaw (towards its left).
export function turned({ yaw = 0, pitch = 0, roll = 0 }) {
  const [cy, sy, cp, sp, cr, sr] = [yaw, pitch, roll].flatMap((a) => [Math.cos(a), Math.sin(a)]);
  const turn = (x, y, z) => {
    const x1 = x * cr - y * sr,
      y1 = x * sr + y * cr,
      y2 = y1 * cp - z * sp,
      z2 = y1 * sp + z * cp;
    return vec(x1 * cy + z2 * sy, y2, z2 * cy - x1 * sy);
  };
  return [turn(1, 0, 0), turn(0, 1, 0), turn(0, 0, 1)];
}
// A vector given along a set of axes.
export const along = ([X, Y, Z], { x, y, z }) => add(add(times(X, x), Y, y), Z, z);
