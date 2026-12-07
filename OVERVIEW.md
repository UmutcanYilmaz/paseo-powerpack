Paseo Powerpack adds non-destructive Git checkpoints with safe rewind and worktree forking, a multi-repo GitHub pull request inbox with one-click worktree review, and multi-stage agent workflow pipelines.

Checkpoints use a temporary Git index file to snapshot tracked, modified, and untracked files under `refs/paseo-checkpoints/` without altering `HEAD` or your active staging area. Rewinding automatically records an `auto-before-rewind` snapshot before restoring files from the selected ref, and any checkpoint can be forked into a sibling Git worktree.

The pull request inbox scans local Git repositories and queries GitHub via the `gh` CLI. Opening a pull request creates or reuses a sibling Git worktree and can optionally launch a Paseo review agent inside that worktree. Workflow pipelines run stages as asynchronous Paseo CLI subprocesses according to their dependency graph, passing upstream stage outputs into downstream prompts and persisting run state to `~/.paseo/powerpack-workflows.json`.

Requires Paseo 0.18.2 or later on Linux or macOS with `git` on `PATH`. The pull request inbox requires an authenticated GitHub CLI (`gh`) session for the repositories you scan. Workflow pipelines require configured Paseo providers such as `claude`, `codex`, `opencode-acp`, `mistral-vibe`, or `antigravity`.

The Checkpoints panel, slash commands (`/checkpoint`, `/rewind-checkpoint`, `/fork-worktree`), and Command Center actions operate on the active workspace directory. Pull request scanning checks `PASEO_PROJECTS_DIRS` (if set), `~/Projects`, and `~/projects` up to one directory level deep, returning up to 20 open pull requests per repository. Workflow runs execute on the host where the plugin daemon runs.
