"""CareVault handwriting reader: an open vision model served by vLLM on Modal, scaled to zero.

It reads one photo of a prescription page into strict JSON (server/readHandwriting.ts), for
POST /api/extract with CLOUD_READING=modal. Only the CareVault server talks to it:

- Model: Qwen/Qwen3-VL-8B-Instruct, Apache-2.0 (https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct).
- Every request needs the key in the Modal secret "carevault-read-key" (VLLM_API_KEY), sent as
  "Authorization: Bearer <key>". vLLM refuses /v1 requests without it.
- Nothing is kept: requests are not logged (vLLM's default since 0.10, and the access log is off),
  the image cache is off (--mm-processor-cache-gb 0) and so is the prefix cache, so no image or
  any part of it outlives its request. The only volume holds the model weights from Hugging Face.
- Limits: one image per request, 8192 tokens per request, one container, two requests at a time,
  and Modal stops a request after 3 minutes. The CareVault server sends at most 6 MB and waits at
  most READ_MODEL_TIMEOUT_MS.
- The device sends a photo only after the person cropped it, covered the name, phone number and
  address, saw the exact image and agreed (src/ui/components/CloudConsentPanel.tsx).

Deploy with deploy/modal/deploy.sh read (see DEPLOY.md). Nothing here runs until you deploy it.
"""

import os
import subprocess

import modal

MODEL = os.environ.get("CAREVAULT_READ_MODEL", "Qwen/Qwen3-VL-8B-Instruct")
SERVED_NAME = "carevault-read"
# An L4 (24 GB) holds the 8B model in bf16 with room for one page at a time; it is Modal's
# cheapest GPU that does. Set CAREVAULT_READ_GPU to try another.
GPU = os.environ.get("CAREVAULT_READ_GPU", "L4")
PORT = 8000

image = (
    modal.Image.debian_slim(python_version="3.12")
    # 0.11.0 is the first vLLM release that serves Qwen3-VL.
    .pip_install("vllm==0.11.0", "huggingface_hub[hf_transfer]==0.35.3")
    .env({"HF_HUB_ENABLE_HF_TRANSFER": "1", "VLLM_NO_USAGE_STATS": "1", "DO_NOT_TRACK": "1"})
)

# Model weights only, so a cold start does not download them again. No image is written here.
weights = modal.Volume.from_name("carevault-read-weights", create_if_missing=True)

APP_NAME = "carevault-read"
app = modal.App(APP_NAME)


@app.function(
    image=image,
    gpu=GPU,
    # Asleep after 5 idle minutes, so an unused reader costs nothing.
    scaledown_window=5 * 60,
    # Modal stops any request still running after 3 minutes.
    timeout=3 * 60,
    # One GPU at most, whatever the traffic: the monthly credit cannot be spent faster than that.
    max_containers=1,
    volumes={"/root/.cache/huggingface": weights},
    secrets=[modal.Secret.from_name("carevault-read-key")],
)
@modal.concurrent(max_inputs=2)
@modal.web_server(port=PORT, startup_timeout=10 * 60, label=f"{APP_NAME}-serve")
def serve():
    if not os.environ.get("VLLM_API_KEY"):
        raise RuntimeError("The secret carevault-read-key must set VLLM_API_KEY.")
    subprocess.Popen(
        [
            "vllm", "serve", MODEL,
            "--served-model-name", SERVED_NAME,
            "--host", "0.0.0.0",
            "--port", str(PORT),
            # vLLM reads the key from VLLM_API_KEY and refuses /v1 requests without it.
            "--max-model-len", "8192",
            "--max-num-seqs", "2",
            "--gpu-memory-utilization", "0.92",
            "--limit-mm-per-prompt", '{"image": 1}',
            # Nothing of an image outlives its request.
            "--mm-processor-cache-gb", "0",
            "--no-enable-prefix-caching",
            "--generation-config", "vllm",
            "--disable-log-stats",
            "--disable-uvicorn-access-log",
            "--uvicorn-log-level", "warning",
        ]
    )
