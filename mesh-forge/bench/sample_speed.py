"""C2: seconds per diffusion step of the 2mv shape model, as loaded vs with the image encoder moved to the CPU after
encoding (frees VRAM: if steps were spilling into shared memory, they get faster). 6 steps each, fox views.
  .venv/Scripts/python.exe bench/sample_speed.py <run>"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import torch  # noqa: E402
from PIL import Image  # noqa: E402

from meshforge import core  # noqa: E402

run = Path(sys.argv[1]).resolve()
views = {"front": Image.open(run / "prepared.png")}
for k, az in (("left", 90), ("back", 180), ("right", 270)):
    views[k] = core.cut_out(Image.open(run / f"view_{az}.png"))
pipe = core.load_hunyuan(mv=True)
step_times = []
model_fwd = pipe.model.forward


def timed(*a, **k):
    torch.cuda.synchronize()
    t = time.time()
    r = model_fwd(*a, **k)
    torch.cuda.synchronize()
    step_times.append(time.time() - t)
    return r


pipe.model.forward = timed
encode = pipe.encode_cond
for mode in ("as_loaded", "encoder_on_cpu", "as_loaded"):
    if mode == "encoder_on_cpu":
        def enc(*a, **k):
            pipe.conditioner.to(core.DEVICE)
            r = encode(*a, **k)
            pipe.conditioner.to("cpu")
            core._free_gpu()
            return r
        pipe.encode_cond = enc
    else:
        pipe.encode_cond = encode
        pipe.conditioner.to(core.DEVICE)
    step_times.clear()
    torch.cuda.reset_peak_memory_stats()
    pipe(image=views, num_inference_steps=6, octree_resolution=380, generator=torch.manual_seed(0), output_type="latent")
    free, total = torch.cuda.mem_get_info()
    print(f"SPEED {mode}: {sum(step_times[1:]) / len(step_times[1:]):.2f} s/step, torch peak "
          f"{torch.cuda.max_memory_allocated() / 1e9:.2f} GB, device used now {(total - free) / 1e9:.2f} GB", flush=True)
