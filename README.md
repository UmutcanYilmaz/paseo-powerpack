# Paseo Powerpack

[![Release](https://img.shields.io/github/v/release/UmutcanYilmaz/paseo-powerpack)](https://github.com/UmutcanYilmaz/paseo-powerpack/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-blue.svg)](tsconfig.json)

**Git checkpoints with safe rewind & worktree forking, multi-repo GitHub PR inbox, and DAG multi-agent workflow pipelines for [Paseo](https://github.com/getpaseo/paseo) and Claude Code.**

![Paseo Powerpack Checkpoints & Fork Panel](assets/screenshot.png)

## Features

1. **Non-Destructive Git Checkpoints (`refs/paseo-checkpoints/`)**
   - Snapshots tracked, modified, and untracked workspace files using a temporary Git index file without mutating `HEAD` or your active staging area.
   - Automatically records an `auto-before-rewind` checkpoint prior to restoring any snapshot.
   - Fork any checkpoint directly into an isolated Git worktree (`/checkpoint`, `/rewind-checkpoint`, `/fork-worktree`).

2. **Multi-Repo GitHub Pull Request Inbox**
   - Discovers local Git repositories across `~/Projects`, `~/projects`, or custom `PASEO_PROJECTS_DIRS` and queries open PRs via `gh`.
   - Safe sibling worktree checkout that stops on checkout conflicts and asks for explicit confirmation showing the target worktree before resetting any branch, with optional automatic review-agent launch.

3. **DAG Multi-Stage Agent Workflow Pipelines**
   - Orchestrates asynchronous multi-agent pipelines (`claude`, `codex`, `opencode-acp`, `mistral-vibe`, `antigravity`) according to stage dependency graphs (`dependsOn`), forwarding upstream stage outputs into downstream prompts.
   - Includes ready-to-run presets (*Committee Debate -> Worktree Build -> QA Review*, *Fast Implement -> Dual Security & QA Review*) plus custom pipeline authoring.

## Requirements

- [Paseo](https://github.com/getpaseo/paseo) `>= 0.18.2`
- `git` on `PATH`
- GitHub CLI (`gh`) authenticated for PR Inbox scanning

## Installation & Development

```bash
git clone https://github.com/UmutcanYilmaz/paseo-powerpack.git
cd paseo-powerpack
pnpm install
pnpm run typecheck
```

## License

MIT © [Umutcan Yılmaz](https://umutcanyilmaz.com)
