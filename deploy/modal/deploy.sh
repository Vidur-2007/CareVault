#!/usr/bin/env bash
# Deploys CareVault to Modal with your own Modal account (see DEPLOY.md).
#   deploy/modal/deploy.sh web    the app and its server (CPU, scales to zero)
#   deploy/modal/deploy.sh qwen   the open model for Ask (GPU, scales to zero)
#   deploy/modal/deploy.sh read   the open vision model that reads handwritten prescriptions
#   deploy/modal/deploy.sh push   the dose-reminder sender, once a minute (CPU, a few seconds each)
#   deploy/modal/deploy.sh warm   wakes the model a few minutes before a demo
set -euo pipefail
cd "$(dirname "$0")/../.."

if ! command -v modal >/dev/null 2>&1; then
  echo "Install the Modal CLI and log in first:  pip install modal  &&  modal setup"
  exit 1
fi

has_secret() { modal secret list 2>/dev/null | grep -q "$1"; }

case "${1:-}" in
  web)
    # Optional settings for the server; an empty secret keeps cloud reading and the AI off.
    has_secret carevault-web || modal secret create carevault-web CAREVAULT_WEB=1 >/dev/null
    modal deploy deploy/modal/web.py
    ;;
  qwen)
    if ! has_secret carevault-qwen-key; then
      key="$(openssl rand -hex 32)"
      modal secret create carevault-qwen-key VLLM_API_KEY="$key" >/dev/null
      # The key goes into the git-ignored .env, never onto the screen or into the repository.
      touch .env
      grep -v '^ASK_MODEL_KEY=' .env > .env.tmp || true
      echo "ASK_MODEL_KEY=$key" >> .env.tmp && mv .env.tmp .env && chmod 600 .env
      echo "Created the Modal secret carevault-qwen-key and wrote ASK_MODEL_KEY to .env."
    fi
    modal deploy deploy/modal/ask_qwen.py
    echo
    echo "The first start after a deploy takes about 4 minutes: it makes the memory snapshot that"
    echo "later cold starts restore in about 20 seconds. Run '$0 warm' now so no visitor waits for it."
    echo "Next, in .env:"
    echo "  ASK_MODEL_URL=<the address printed above, ending in modal.run>/v1"
    echo "  ASK_MODEL_NAME=carevault-ask"
    echo "Leave ASK_PROVIDER unset until scripts/ask-compare.ts passes (DEPLOY.md)."
    ;;
  read)
    if ! has_secret carevault-read-key; then
      key="$(openssl rand -hex 32)"
      modal secret create carevault-read-key VLLM_API_KEY="$key" >/dev/null
      # The key goes into the git-ignored .env, never onto the screen or into the repository.
      touch .env
      grep -v '^READ_MODEL_KEY=' .env > .env.tmp || true
      echo "READ_MODEL_KEY=$key" >> .env.tmp && mv .env.tmp .env && chmod 600 .env
      echo "Created the Modal secret carevault-read-key and wrote READ_MODEL_KEY to .env."
    fi
    modal deploy deploy/modal/read_vision.py
    echo
    echo "Next, in .env (and on Render), with the address printed above:"
    echo "  READ_MODEL_URL=<the address, ending in modal.run>/v1"
    echo "  READ_MODEL_NAME=carevault-read"
    echo "  CLOUD_READING=modal      (turns handwriting reading on; CLOUD_READING=off turns it off)"
    ;;
  push)
    # The dose-reminder sender, once a minute. Its secret is made from five lines of .env (Supabase
    # and the VAPID keys from scripts/push-keys.ts); only those lines are read, and nothing is printed.
    env_value() { [ -f .env ] && grep -m1 "^$1=" .env | cut -d= -f2- | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//'; }
    for name in SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY VAPID_SUBJECT; do
      [ -n "$(env_value "$name")" ] || { echo "Set $name in .env first (VAPID_*: npx tsx scripts/push-keys.ts mailto:you@example.org)."; exit 1; }
    done
    modal secret create --force carevault-push \
      SUPABASE_URL="$(env_value SUPABASE_URL)" \
      SUPABASE_SERVICE_ROLE_KEY="$(env_value SUPABASE_SERVICE_ROLE_KEY)" \
      VAPID_PUBLIC_KEY="$(env_value VAPID_PUBLIC_KEY)" \
      VAPID_PRIVATE_KEY="$(env_value VAPID_PRIVATE_KEY)" \
      VAPID_SUBJECT="$(env_value VAPID_SUBJECT)" >/dev/null
    modal deploy deploy/modal/push_cron.py
    echo "The sender runs every minute. Set VAPID_PUBLIC_KEY on Render to the same public key."
    ;;
  warm)
    # Only these two lines of .env are read: the rest of the file is not run as shell.
    env_value() { [ -f .env ] && grep -m1 "^$1=" .env | cut -d= -f2- | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//'; }
    ASK_MODEL_URL="${ASK_MODEL_URL:-$(env_value ASK_MODEL_URL)}"
    ASK_MODEL_KEY="${ASK_MODEL_KEY:-$(env_value ASK_MODEL_KEY)}"
    : "${ASK_MODEL_URL:?Set ASK_MODEL_URL in .env}" "${ASK_MODEL_KEY:?Set ASK_MODEL_KEY in .env}"
    echo "Waking the model (the first start can take a few minutes)…"
    curl -sf -m 900 -H "Authorization: Bearer $ASK_MODEL_KEY" "$ASK_MODEL_URL/models" >/dev/null && echo "The model is awake."
    ;;
  *)
    echo "Usage: $0 web|qwen|read|push|warm"
    exit 2
    ;;
esac
