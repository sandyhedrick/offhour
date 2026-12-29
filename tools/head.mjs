// Smooth, faceless display heads. `head(kind)` returns a distance function in body space.
import { joint, JOINT, smin, cone, ell, mix, sstep, FEM, SEAM } from './sdf.mjs';
export const SIZE = 1.04,
  EYE = 1.692,
  HZ = 0.014;
const V = {
  m: { fem: 0, w: 0.95, jaw: 0.034, chin: -0.099, neck: 0.93 },
  f: { fem: 1, w: 0.9, jaw: 0.027, chin: -0.097, neck: 0.86 },
};
// The f shape fitted to the straight-cut body.
V.w = { ...V.f, neck: 0.88, fem: 0 };
export function head(kind) {
  const q = V[kind],
    fx = q.fem ? FEM : [1, 1, 1];
  return (X, Y, Z) => {
    const x = X / SIZE / q.w,
      y = (Y - EYE) / SIZE,
      z = (Z - HZ) / SIZE,
      xs = Math.hypot(x, 0.012);
    // A round column that starts as the joint's circle, leans forward a little and slims under the skull.
    const t = sstep(SEAM, 1.63, Y),
      nk = joint(
        X / fx[0],
        (Z - 0.2 * Math.max(0, Y - SEAM) * t) / fx[2],
        mix(JOINT + 0.0009, JOINT * q.neck, t),
        q.fem,
      );
    if (y > 0.2) return Math.hypot(x, y - 0.034, z + 0.012) - 0.08;
    // Skull, a long face plane that narrows to the chin, and a soft jaw line.
    let d = ell(x, y, z, 0, 0.034, -0.012, 0.074, 0.08, 0.094);
    d = smin(d, ell(x, y, z, 0, -0.012, 0.03, 0.058, 0.094, 0.06), 0.07);
    d = smin(d, cone(xs, y, z, [q.jaw, -0.05, 0.012], [0.012, q.chin + 0.02, 0.054], 0.017, 0.015), 0.075);
    return smin(d, (nk + 7 * Math.max(0, Y - 1.6) ** 2) / SIZE, 0.045) * SIZE;
  };
}
