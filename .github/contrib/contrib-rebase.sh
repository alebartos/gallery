#!/usr/bin/env bash
# Rebases our commits (everything after the Gallery release the branch sits on) onto a newer Gallery release tag.
# The base is the nearest v* tag, not a merge base with open-noodle main: that branch gets rewritten on upstream syncs.
# Needs the open-noodle v* tags. Usage: contrib-rebase.sh <branch-ref> <tag-ref>
#   generated files (OpenAPI, SDK, SQL queries): take the release side; the workflow regenerates them.
#   list files (migration ORDER, revert script, registries, i18n overlay): release side + the lines our commit adds.
#   anything else: abort, exit 1.
set -euo pipefail
branch=$1 tag=$2
here=$(cd "$(dirname "$0")" && pwd)

generated='^(open-api/immich-openapi-specs\.json|packages/sdk/src/fetch-client\.ts|server/src/queries/.*\.sql)$'
lists='^(server/src/schema/migrations-gallery/ORDER|scripts/revert-to-immich\.sql|server/src/gallery/index\.ts|server/src/schema/gallery\.ts|server/src/schema/gallery-upstream-fks\.json|i18n/gallery/[A-Za-z_]+\.json)$'
known='^(web/src/lib/components/timeline/SelectionToolbar\.svelte|web/src/lib/utils/file-uploader\.ts|server/src/services/media\.service\.spec\.ts)$'

base=$(git describe --tags --abbrev=0 --match 'v[0-9]*' "$branch")
echo "Replaying $(git rev-list --count "$base..$branch") commits from $base onto $tag"
git checkout -q --detach "$branch"
git rebase --onto "$tag" "$base" >/dev/null 2>&1 && exit 0
while true; do
  conflicted=$(git diff --name-only --diff-filter=U)
  if [ -n "$conflicted" ]; then
    other=$(grep -Ev "$generated|$lists|$known" <<<"$conflicted" || true)
    if [ -n "$other" ]; then
      echo "Conflicts that need a human:" >&2
      echo "$other" >&2
      git rebase --abort
      exit 1
    fi
    gen=$(grep -E "$generated" <<<"$conflicted" || true)
    lst=$(grep -E "$lists" <<<"$conflicted" || true)
    known_conflicts=$(grep -E "$known" <<<"$conflicted" || true)
    # During a rebase "ours" is the release side.
    [ -n "$gen" ] && git checkout --ours -- $gen
    [ -n "$lst" ] && python3 "$here/resolve-lists.py" $lst
    if [ -n "$known_conflicts" ]; then
      git checkout --ours -- $known_conflicts
      if ! python3 "$here/resolve-known-conflicts.py" $known_conflicts; then
        git rebase --abort
        exit 1
      fi
    fi
    git add -- $conflicted
  fi
  GIT_EDITOR=true git rebase --continue >/dev/null 2>&1 && exit 0
  if [ -z "$(git diff --name-only --diff-filter=U)" ]; then
    git rebase --abort
    exit 1
  fi
done
