# Stand-in for fpsample on Kaggle, which has no Python 3.13 wheel for it: P3-SAM only calls fps_sampling, plain
# farthest point sampling. fpsample's default also starts from a random point, so the laptop isn't repeatable either.
import numpy as np


def fps_sampling(pc, n_samples, start_idx=None):
    pc = np.asarray(pc, dtype=np.float64)
    sel = np.empty(n_samples, dtype=np.int64)
    idx = np.random.randint(len(pc)) if start_idx is None else int(start_idx)
    dist = np.full(len(pc), np.inf)
    for i in range(n_samples):
        sel[i] = idx
        dist = np.minimum(dist, ((pc - pc[idx]) ** 2).sum(1))
        idx = int(dist.argmax())
    return sel
