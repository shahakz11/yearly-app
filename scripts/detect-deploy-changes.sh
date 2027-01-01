#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: $0 --target <label> --mode <push|schedule> --skip-description <text> [--skip-target <label>] -- <watched-path>..." >&2
  exit 2
}

TARGET_LABEL=""
QUERY_MODE=""
SKIP_DESCRIPTION=""
SKIP_TARGET=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target)
      [[ $# -ge 2 ]] || usage
      TARGET_LABEL="$2"
      shift 2
      ;;
    --mode)
      [[ $# -ge 2 ]] || usage
      QUERY_MODE="$2"
      shift 2
      ;;
    --skip-description)
      [[ $# -ge 2 ]] || usage
      SKIP_DESCRIPTION="$2"
      shift 2
      ;;
    --skip-target)
      [[ $# -ge 2 ]] || usage
      SKIP_TARGET="$2"
      shift 2
      ;;
    --)
      shift
      break
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      ;;
  esac
done

WATCHED_PATHS=("$@")

if [[ -z "${TARGET_LABEL}" || -z "${QUERY_MODE}" || -z "${SKIP_DESCRIPTION}" || ${#WATCHED_PATHS[@]} -eq 0 ]]; then
  usage
fi

if [[ "${QUERY_MODE}" != "push" && "${QUERY_MODE}" != "schedule" ]]; then
  echo "Unsupported query mode '${QUERY_MODE}'. Expected 'push' or 'schedule'." >&2
  exit 2
fi

if [[ -z "${SKIP_TARGET}" ]]; then
  SKIP_TARGET="${TARGET_LABEL}"
fi

ZERO_SHA="0000000000000000000000000000000000000000"
BEFORE_SHA="${BEFORE_SHA:-}"
AFTER_SHA="${AFTER_SHA:-}"

if [[ "${QUERY_MODE}" == "push" ]]; then
  if [[ "${EVENT_NAME:-}" == "push" ]]; then
    if RESOLVED_SHA="$(gh api "repos/${GITHUB_REPOSITORY}/actions/workflows/deploy.yml/runs?branch=main&status=success&per_page=20" \
      | jq -r --arg run_id "${CURRENT_RUN_ID:-}" '[(.workflow_runs // [])[] | select((.id | tostring) != $run_id and (.event == "push" or .event == "workflow_dispatch"))] | .[0].head_sha // empty')"; then
      BEFORE_SHA="${RESOLVED_SHA}"
    else
      echo "Failed to query GitHub Actions API for previous successful ${TARGET_LABEL} deploy run; defaulting to deploy ${TARGET_LABEL}."
      BEFORE_SHA=""
    fi
  fi
elif [[ "${QUERY_MODE}" == "schedule" ]]; then
  if [[ "${EVENT_NAME:-}" == "schedule" ]]; then
    if SCHEDULE_RUNS="$(gh api "repos/${GITHUB_REPOSITORY}/actions/workflows/deploy.yml/runs?branch=main&status=success&event=schedule&per_page=5")" \
      && DISPATCH_RUNS="$(gh api "repos/${GITHUB_REPOSITORY}/actions/workflows/deploy.yml/runs?branch=main&status=success&event=workflow_dispatch&per_page=5")" \
      && RESOLVED_SHA="$(jq -n -r \
        --arg run_id "${CURRENT_RUN_ID:-}" \
        --argjson sched "${SCHEDULE_RUNS}" \
        --argjson disp "${DISPATCH_RUNS}" \
        '[((($sched.workflow_runs // []) + ($disp.workflow_runs // []))[]) | select((.id | tostring) != $run_id)] | sort_by([.created_at // "", .id // 0]) | last | .head_sha // empty')"; then
      BEFORE_SHA="${RESOLVED_SHA}"
    else
      echo "Failed to query GitHub Actions API for previous successful scheduled/dispatched ${TARGET_LABEL} deploy run; defaulting to deploy ${TARGET_LABEL}."
      BEFORE_SHA=""
    fi
  fi
fi

echo "Resolved base SHA for ${TARGET_LABEL} (${EVENT_NAME:-manual}): ${BEFORE_SHA:-<none>}"
if [[ -z "${BEFORE_SHA}" || "${BEFORE_SHA}" == "${ZERO_SHA}" ]] \
  || ! git cat-file -e "${BEFORE_SHA}^{commit}" 2>/dev/null \
  || ! git merge-base --is-ancestor "${BEFORE_SHA}" "${AFTER_SHA}" 2>/dev/null; then
  echo "Base commit '${BEFORE_SHA:-<none>}' unavailable or not an ancestor of '${AFTER_SHA}'; defaulting to deploy ${TARGET_LABEL}."
  echo "changed=true" >> "${GITHUB_OUTPUT}"
  exit 0
fi

echo "Comparing ${TARGET_LABEL} changes across range: ${BEFORE_SHA}..${AFTER_SHA}"
CHANGED_FILES="$(git diff --name-only "${BEFORE_SHA}" "${AFTER_SHA}" -- "${WATCHED_PATHS[@]}")"
if [[ -n "${CHANGED_FILES}" ]]; then
  echo "${TARGET_LABEL}-relevant files changed (${BEFORE_SHA}..${AFTER_SHA}):"
  printf '%s\n' "${CHANGED_FILES}"
  echo "changed=true" >> "${GITHUB_OUTPUT}"
else
  echo "No changes under ${SKIP_DESCRIPTION} across ${BEFORE_SHA}..${AFTER_SHA}; skipping ${SKIP_TARGET} deployment."
  echo "changed=false" >> "${GITHUB_OUTPUT}"
fi
