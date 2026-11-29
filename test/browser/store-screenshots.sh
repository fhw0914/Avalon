#!/usr/bin/env bash
# Called only by the trusted feature-push jobs with private synthetic test accounts.
set -euo pipefail
case "$1" in
  board) scenes='hall-desktop free-seat seat-request seat-assigned screen-1366x768 screen-1440x900 screen-1920x1080 screen-mobile own-role speaking-order final-team private-card private-board voice-bar voice-settings ten-mobile' ;;
  media) scenes='lobby-voice-live speaker-voice-live' ;;
  *) exit 2 ;;
esac
captures=$2
repo=$3
branch=qa/round-table-v4-evidence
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
  file="v4-$scene.png"
  test "$(file --brief --mime-type "$captures/$file")" = 'image/png'
  install -m 644 "$captures/$file" "screenshots/$file"
  git add -- "screenshots/$file"
done
if ! git diff --cached --quiet; then
  git commit -m "Capture V4 $1 synthetic scenes at ${GITHUB_SHA:0:12}"
  git push origin "HEAD:refs/heads/$branch"
fi
