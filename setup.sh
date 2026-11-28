#!/bin/bash
# One-time setup for Poetry Watch. Run from this folder:  ./setup.sh <ntfy-topic>
# Needs the GitHub CLI (gh) signed in as termraider:  gh auth status
set -e
REPO=termraider/poetry-watch
TOPIC="$1"; [ -n "$TOPIC" ] || { echo "Usage: ./setup.sh <ntfy-topic>"; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Sign in first: gh auth login"; exit 1; }
gh auth setup-git
git remote remove origin 2>/dev/null || true
git remote add origin "https://github.com/$REPO.git"
git push -u origin main
echo "$TOPIC" | gh secret set NTFY_TOPIC -R "$REPO"
gh api -X POST "repos/$REPO/pages" -f build_type=legacy -f 'source[branch]=main' -f 'source[path]=/' >/dev/null 2>&1 \
  || gh api -X PUT "repos/$REPO/pages" -f build_type=legacy -f 'source[branch]=main' -f 'source[path]=/' >/dev/null
gh workflow run check.yml -R "$REPO" -f force=1
echo "✅ Pushed, NTFY_TOPIC saved, Pages on, first check started."
echo "   Watch it:  gh run watch -R $REPO \$(gh run list -R $REPO -L 1 --json databaseId -q '.[0].databaseId')"
echo "   Site (live in ~2 min): https://termraider.github.io/poetry-watch/"
