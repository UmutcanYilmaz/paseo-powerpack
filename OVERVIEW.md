Paseo Powerpack adds Git checkpoints with rewind and worktree forking, a multi-repo GitHub pull request inbox with one-click worktree review, and multi-stage agent workflow pipelines.

## How it works

Checkpoints use a temporary Git index file to snapshot tracked, modified, and untracked files under `refs/paseo-checkpoints/` without altering HEAD or your staging area. Rewinding automatically saves an `auto-before-rewind` snapshot before restoring files from the selected ref.

The pull request inbox scans local Git repositories and queries GitHub via the `gh` CLI. Opening a pull request creates or reuses a sibling Git worktree and can optionally start a Paseo review agent in that worktree.

Workflow pipelines run stages as asynchronous Paseo CLI subprocesses according to their dependency graph, persisting run state and stage outputs to `~/.paseo/powerpack-workflows.json`.

## Setup

Requires Paseo 0.18.2 or later on Linux or macOS, with `git` on PATH. The pull request inbox requires the GitHub CLI (`gh`) authenticated for the repositories you want to scan. Workflow pipelines require configured Paseo providers such as `antigravity`, `claude`, `mistral-vibe`, or `opencode-acp`.

## Capabilities and limits

- Checkpoints panel, slash commands (`/checkpoint`, `/rewind-checkpoint`, `/fork-worktree`), and Command Center actions operate on the active workspace directory.
- Pull request scanning checks `PASEO_PROJECTS_DIRS` (if set), `~/Projects`, and `~/projects` up to one directory level deep, returning up to 20 open pull requests per repository.
- Workflow state is stored locally in `~/.paseo/powerpack-workflows.json` and runs agents only on the host where the plugin daemon runs.
