#!/usr/bin/env bash
# Print the latest successfully published Pages revision other than the candidate.
set -euo pipefail
repo=${GITHUB_REPOSITORY:-fadedDexofan/dargroth-atlas}
candidate=${GITHUB_SHA:-$(git rev-parse HEAD)}
page=1
while true; do
  deployments=$(gh api "repos/$repo/deployments?environment=github-pages&per_page=50&page=$page" \
    --jq 'sort_by(.created_at, .id) | reverse | .[] | [.id, .sha] | @tsv')
  [[ -n "$deployments" ]] || break
  while read -r id sha; do
    [[ "$sha" != "$candidate" ]] || continue
    [[ "$id" =~ ^[0-9]+$ && "$sha" =~ ^[a-f0-9]{40}$ ]] || exit 1
    # Superseded deployments can have an inactive status after success.
    published=$(gh api "repos/$repo/deployments/$id/statuses?per_page=100" --jq 'any(.[]; .state == "success")')
    if [[ "$published" == true ]]; then
      printf '%s\n' "$sha"
      exit 0
    fi
  done <<< "$deployments"
  ((page += 1))
done
echo "No distinct successful Pages deployment found for $repo" >&2
exit 1
