#!/usr/bin/env bash
# Runs ON the server. Usage: REGISTRY=dockeruser TAG=12-abc1234 HOST_PORT=3000 ./deploy.sh dev
# Pulls the images, starts the stack, waits until the gateway AND both services report healthy,
# and rolls back to the last good tag if they don't.
set -euo pipefail

ENV_NAME="${1:?usage: deploy.sh <env-name>}"
: "${REGISTRY:?REGISTRY required}" "${TAG:?TAG required}" "${HOST_PORT:?HOST_PORT required}"

cd "$(dirname "$0")"

if docker compose version >/dev/null 2>&1; then
  DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  DC="docker-compose"
else
  echo "Neither 'docker compose' nor 'docker-compose' is installed" >&2
  exit 1
fi

export REGISTRY TAG HOST_PORT
export COMPOSE_PROJECT_NAME="hrms-${ENV_NAME}"

PREV_TAG=""
[ -f .last_good_tag ] && PREV_TAG="$(cat .last_good_tag)"

check_all() {
  for path in /health /health/employee /health/attendance; do
    curl -fsS "http://127.0.0.1:${HOST_PORT}${path}" >/dev/null 2>&1 || return 1
  done
}

wait_healthy() {
  for _ in $(seq 1 45); do
    check_all && return 0
    sleep 2
  done
  return 1
}

echo ">> [${ENV_NAME}] deploying ${REGISTRY}/hrms-*:${TAG} on port ${HOST_PORT} (previous: ${PREV_TAG:-none})"
$DC pull
$DC up -d --remove-orphans

if wait_healthy; then
  echo "$TAG" > .last_good_tag
  echo ">> [${ENV_NAME}] healthy"
  docker image prune -f --filter "label=app=hrms" >/dev/null || true
  exit 0
fi

echo ">> [${ENV_NAME}] NOT healthy. Last logs:" >&2
$DC ps >&2 || true
$DC logs --tail=40 >&2 || true

if [ -n "$PREV_TAG" ]; then
  echo ">> rolling back to ${PREV_TAG}" >&2
  export TAG="$PREV_TAG"
  $DC up -d --remove-orphans
  if wait_healthy; then echo ">> rollback OK (running ${PREV_TAG})" >&2; fi
fi
exit 1
