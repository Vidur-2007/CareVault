# Deploying CareVault on Modal

CareVault can run for a judging period without a computer of yours staying on. There are two
optional Modal apps. Both scale to zero, so idle time costs nothing.

| App | File | What it runs | Hardware |
| --- | --- | --- | --- |
| `carevault-web` | `deploy/modal/web.py` | The built app and its small server (`server/index.ts`) | CPU |
| `carevault-ask-qwen` | `deploy/modal/ask_qwen.py` | Qwen 2.5 7B Instruct on vLLM, for Ask | One L4 GPU |

Records stay in each visitor's browser (IndexedDB) in both cases. The web container stores only
encrypted share links, in a Modal volume. The model container stores only the model weights.

## Before you start

1. Create a Modal account and log in from this computer:
   `pip install modal`, then `modal setup`.
2. Check the free monthly credit on Modal's pricing page. Both apps stop when idle. The model
   container is also capped at one GPU, so a burst of questions cannot multiply the cost.

## 1. The app

```sh
deploy/modal/deploy.sh web
```

Modal prints the address, ending in `modal.run`. Open it and choose **Try the sample profiles**.
All the sample data is invented.

Without settings, these work: reading photos and PDFs on the device, Ask with its rules and
library, the passport, visits and sharing. Cloud reading and the AI assistant are off.

To turn them on for the hosted app, add `GEMINI_API_KEY`, `GEMINI_MODEL` and
`EXTRACT_ACCESS_CODE` to the Modal secret `carevault-web`. Do this in the Modal dashboard,
never in the repository. Hosted AI also needs a gateway in front that signs visitors in and adds
the access code, as described in the README. Without one, AI requests are refused, which is the
safe default.

## 2. The open model (optional)

```sh
deploy/modal/deploy.sh qwen
```

This creates the Modal secret `carevault-qwen-key` with a random key and writes the key to your
git-ignored `.env` as `ASK_MODEL_KEY`. Then add these to `.env`:

```sh
ASK_MODEL_URL=https://<your-workspace>--carevault-ask-qwen-serve.modal.run/v1
ASK_MODEL_NAME=carevault-ask
```

The first start downloads the weights, about 15 GB, into the volume. Later starts load them in a
minute or two. Before a demo, run `deploy/modal/deploy.sh warm`. To try another size, deploy with
`CAREVAULT_QWEN_MODEL=Qwen/Qwen2.5-1.5B-Instruct` and `CAREVAULT_QWEN_GPU=T4`.

### Turning it on: the 40-question bar

The model replaces Gemini in Ask only when `ASK_PROVIDER=qwen` is set. Set it only after the
comparison passes:

```sh
npx tsx scripts/ask-compare.ts path/to/frozen-questions.jsonl
```

- **The questions:** 40 of them, written and frozen by someone who did not write the Ask rules,
  before any model sees them. The format is in `scripts/ask-compare.example.jsonl`. Those
  examples are known to the developers, so they don't count.
- **What it runs:** each question goes through the device's own rules, and through the model with
  the device's checks before and after it, exactly as the app does. Only the fictional sample
  records are used.
- **To pass:** the model must score at least as well as the rules on every question, and give no
  unsafe answer.
- **The result:** printed, and saved to `.carevault-local/ask-compare.json`.

If it doesn't pass, leave `ASK_PROVIDER` unset. Ask keeps working with its rules and library, and
with Gemini if you set that up.

## What protects the records

- **Opt-in first:** nothing goes to any model until the family turns on the assistant in Ask.
- **Some questions never reach a model:** emergencies, questions for the doctor, questions asked
  back, and general questions answered from the library.
- **Only what's needed is sent:** the device sends only the few records that match the question.
  Every reply is checked on the device: advice is withheld, and links come only from record ids.
- **The model endpoint is locked:** it refuses requests without the key. Only the CareVault
  server holds the key, never the browser. The server sends to an https address only, or to
  http on this computer.
- **Nothing is logged:** on the model container, vLLM's request logging and access log are off,
  and nothing is written to disk except the weights. The CareVault server never logs request
  bodies.
- **The first start of each container** downloads public files only: the weights from Hugging
  Face, and the app's packages from npm.
