#!/usr/bin/env bash
# Called only by the trusted feature-push jobs with private synthetic test accounts.
set -euo pipefail
version=v5
case "$1" in
  board) scenes='mode-sequential mode-free sequential-initial-team free-initial-team sequential-mobile-team free-mobile-team sequential-final-ballot free-final-ballot quota-admin quota-stopped quota-public quota-new-rooms quota-numeric-stop' ;;
  media) scenes='voice-diagnostics' ;;
  lifecycle) version=v6; scenes='host-management kick-confirmation expiry-warning' ;;
  toolbar)
    version=v7
    scenes=''
    for language in zh en; do
      for scene in toolbar room-settings personal-audio rules-help mobile-menu; do
        scenes+=" $scene-$language"
      done
    done
    ;;
  themes) version=v8; scenes='home board-classic board-templar board-forest board-royal board-arena appearance materials mobile low' ;;
  *) exit 2 ;;
esac
captures=$2
repo=$3
branch=qa/$version-evidence
cd "$repo"
git config user.name github-actions[bot]
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
if git ls-remote --exit-code --heads origin "$branch" >/dev/null; then
  git fetch --quiet --depth=1 origin "refs/heads/$branch"
  git switch --detach FETCH_HEAD
else
  status=$?
  test "$status" -eq 2
  git switch --orphan screenshots
fi
mkdir -p screenshots
for scene in $scenes; do
  file="$version-$scene.png"
  test "$(file --brief --mime-type "$captures/$file")" = 'image/png'
  install -m 644 "$captures/$file" "screenshots/$file"
  git add -- "screenshots/$file"
done
if ! git diff --cached --quiet; then
  git commit -m "Capture ${version^^} $1 synthetic scenes at ${GITHUB_SHA:0:12}"
  git push origin "HEAD:refs/heads/$branch"
fi
