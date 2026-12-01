#!/usr/bin/env bash
set -euo pipefail

root_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
bun_command="${BUN_COMMAND:-bun}"

if [[ "$#" -gt 1 ]]; then
  printf 'usage: %s [pi|omp]\n' "$0" >&2
  exit 2
fi

if [[ "$#" == 1 && "$1" != "pi" && "$1" != "omp" ]]; then
  printf 'unsupported agent: %s\n' "$1" >&2
  printf 'usage: %s [pi|omp]\n' "$0" >&2
  exit 2
fi

if ! command -v "$bun_command" >/dev/null 2>&1; then
  printf 'required command not found: %s\n' "$bun_command" >&2
  exit 1
fi

cd "$root_dir"
package_name="$("$bun_command" -e 'console.log((await Bun.file("package.json").json()).name)')"
package_version="$("$bun_command" -e 'console.log((await Bun.file("package.json").json()).version)')"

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
      pi install "npm:${package_name}@${package_version}"
      ;;
    omp)
      command -v omp >/dev/null 2>&1 || {
        printf 'required command not found: omp\n' >&2
        exit 1
      }
      omp plugin install "${package_name}@${package_version}" --force
      ;;
  esac
  remove_legacy_hooks "$agent"
  printf 'installed %s@%s for %s through the package manager\n' \
    "$package_name" "$package_version" "$agent"
}

for agent in "${agents[@]}"; do
  install_agent "$agent"
done
