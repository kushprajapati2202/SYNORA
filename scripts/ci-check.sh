#!/usr/bin/env bash
# Runs the same checks as the "test" job in .github/workflows/deploy.yml, locally, the way CI runs them:
# no git identity (CI has none), Postgres on localhost:54329, then `npm run typecheck` and `npm test`.
# Also stops on files that would be missing in CI: untracked source files, and staged/unstaged edits
# that the push would not include.
#
#   npm run check:ci          # by hand
#   git push                  # runs automatically once: git config core.hooksPath .githooks
#   SKIP_CI_CHECK=1 git push  # skip in an emergency
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

red() { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }

# 1. Files CI would not have. An untracked .ts file that other code imports passes here and fails in CI.
untracked=$(git ls-files --others --exclude-standard -- 'apps/*' 'packages/*' 'scripts/*' 'tests/*' | grep -E '\.(ts|tsx|js|mjs|sql|json)$' || true)
if [ -n "$untracked" ]; then
  red "Untracked files (CI will not see them). Add them with git add, or delete them:"
  echo "$untracked" | sed 's/^/  /'
  exit 1
fi
if ! git diff --quiet || ! git diff --cached --quiet; then
  red "You have uncommitted changes. CI tests the commit, not your working folder. Commit or stash them first:"
  git status --short | grep -v '^??' | sed 's/^/  /'
  exit 1
fi

# 2. Postgres on the port CI uses.
if ! (exec 3<>/dev/tcp/127.0.0.1/54329) 2>/dev/null; then
  echo "Postgres is not running on 54329; starting it with docker compose …"
  docker compose up -d --wait postgres
fi

# 3. The CI steps, with no global or system git config, as on GitHub's runner.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
echo "typecheck …"; npm run -s typecheck
echo "tests …";     npm test --silent

green "CI checks passed: safe to push."
