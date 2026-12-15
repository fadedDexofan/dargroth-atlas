#!/usr/bin/env bash
# Exercise the release resolver without credentials or network access.
set -euo pipefail
export GITHUB_REPOSITORY=test/atlas
export GITHUB_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export release=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
export failed=cccccccccccccccccccccccccccccccccccccccc

gh() {
  [[ $1 == api && $3 == --jq ]] || return 2
  case "$2" in
    repos/test/atlas/deployments\?*'&page=1')
      printf '4\t%s\n3\t%s\n' "$GITHUB_SHA" "$failed" ;;
    repos/test/atlas/deployments\?*'&page=2')
      case "$scenario" in
        success) printf '2\t%s\n1\t%s\n' "$release" "$failed" ;;
        empty) return 0 ;;
        error) return 22 ;;
        malformed) printf '2\tbad-sha\n' ;;
      esac ;;
    repos/test/atlas/deployments/3/statuses\?*) echo false ;;
    repos/test/atlas/deployments/2/statuses\?*) echo true ;;
    *) return 2 ;;
  esac
}
export -f gh

export scenario=success
[[ $(bash tools/latest-pages.sh) == "$release" ]]
for scenario in empty error malformed; do
  if result=$(bash tools/latest-pages.sh 2>/dev/null); then
    echo "Unexpected release for $scenario: $result" >&2
    exit 1
  fi
  [[ -z $result ]]
done
