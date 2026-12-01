#!/usr/bin/env bash
set -euo pipefail

root_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
package_name="@gbrennon/good-news-everyone"

if [[ "$#" -gt 1 ]]; then
  printf 'usage: %s [pi|omp]\n' "$0" >&2
  exit 2
fi

if [[ "$#" == 1 && "$1" != "pi" && "$1" != "omp" ]]; then
  printf 'unsupported agent: %s\n' "$1" >&2
  printf 'usage: %s [pi|omp]\n' "$0" >&2
  exit 2
fi

if [[ "$#" == 1 ]]; then
  agents=("$1")
else
  agents=(pi omp)
fi

remove_legacy_hooks() {
  local agent="$1"
  local extension_dir
  case "$agent" in
    pi)
      extension_dir="${HOME}/.pi/agent/extensions"
      ;;
    omp)
      extension_dir="${HOME}/.omp/agent/extensions"
      ;;
  esac

  rm -f \
    "$extension_dir/ai-toolkit-notify.ts" \
    "$extension_dir/ai-toolkit-notify-hook.ts" \
    "$extension_dir/gb-agent-notifications-hook.ts" \
    "$extension_dir/good-news-everyone-hook.ts"
  if [[ "$agent" == "omp" ]]; then
    rm -f "${HOME}/.omp/agent/hooks/post/ai-toolkit-notify.ts"
  fi
}

install_agent() {
  local agent="$1"
  case "$agent" in
    pi)
      command -v pi >/dev/null 2>&1 || {
        printf 'required command not found: pi\n' >&2
        exit 1
      }
      pi remove "npm:${package_name}" >/dev/null 2>&1 || true
      pi remove "$root_dir" >/dev/null 2>&1 || true
      pi install "$root_dir" --approve
      ;;
    omp)
      command -v omp >/dev/null 2>&1 || {
        printf 'required command not found: omp\n' >&2
        exit 1
      }
      omp plugin install "$root_dir" --force
      ;;
  esac
  remove_legacy_hooks "$agent"
  printf 'installed checkout for %s through the package manager\n' "$agent"
}

for agent in "${agents[@]}"; do
  install_agent "$agent"
done
