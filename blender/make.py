import sys, os, numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sew, patterns

# make.py -- name L=0.0135 [tag=x] [raise_deg=30] [cloth.friction=3] : any drape setting can be overridden for a test
a = sys.argv[sys.argv.index("--") + 1 :]
name = a[0]
opt = dict(x.split("=") for x in a[1:])
patterns.FEM = False
g = getattr(patterns, name)()
L = float(opt.pop("L", g.pop("L", 0.010)))
tag = opt.pop("tag", "")
for k, v in opt.items():
    (g["cloth"] if k.startswith("cloth.") else g)[k.split(".")[-1]] = float(v)
out = f"{sew.HERE}/out"
os.makedirs(out, exist_ok=True)
after = g.pop("after", None)
r = sew.sew(L=L, **g)
r = after(r, L) if after else r
np.savez(f"{out}/{name}{tag}.npz", **r)
W = r["weld"]
F = r["F"]
e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]]])
q = np.linalg.norm(r["P"][e[:, 0]] - r["P"][e[:, 1]], axis=1) / (
    np.linalg.norm(r["UV"][e[:, 0]] - r["UV"][e[:, 1]], axis=1) + 1e-9
)
print(
    "SAVED",
    name + tag,
    f"stretch 99% {np.quantile(q, 0.99):.2f} max {q.max():.2f}, {(q > 1.5).sum()} edges over 1.5",
    flush=True,
)
