import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { execCommand } from "@getpaseo/plugin/server";
import { existsSync, realpathSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { PrItem, prsCheckoutWorktreeRpc, prsListRpc } from "../shared/prs";
import { formatExecError, resolvePaseoBin, runGh, runGit } from "./exec";

interface GhPrRow {
  number?: unknown;
  title?: unknown;
  headRefName?: unknown;
  author?: { login?: unknown } | null;
  url?: unknown;
  updatedAt?: unknown;
  reviewDecision?: unknown;
}

function defaultProjectRoots(): string[] {
  const home = os.homedir();
  const envRoots = (process.env.PASEO_PROJECTS_DIRS ?? "")
    .split(path.delimiter)
    .map((dir) => dir.trim())
    .filter(Boolean);
  return [
    ...envRoots,
    path.join(home, "Projects"),
    path.join(home, "projects"),
  ];
}

async function isGitDir(dirPath: string): Promise<boolean> {
  try {
    await stat(path.join(dirPath, ".git"));
    return true;
  } catch {
    return false;
  }
}

async function discoverGitRepos(customRoots?: string[]): Promise<string[]> {
  const roots = customRoots?.length ? customRoots : defaultProjectRoots();
  const seen = new Set<string>();
  const repos: string[] = [];

  const addIfGitRepo = async (candidate: string) => {
    if (!(await isGitDir(candidate))) return;
    try {
      const real = realpathSync(candidate);
      if (!seen.has(real)) {
        seen.add(real);
        repos.push(real);
      }
    } catch {
      if (!seen.has(candidate)) {
        seen.add(candidate);
        repos.push(candidate);
      }
    }
  };

  for (const root of roots) {
    if (!existsSync(root)) continue;
    await addIfGitRepo(root);

    let entries;
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      if (entry.name.startsWith(".")) continue;
      await addIfGitRepo(path.join(root, entry.name));
    }
  }

  return repos.sort((a, b) => a.localeCompare(b));
}

function parseGhPrList(repoPath: string, rawJson: string): PrItem[] {
  const parsed = JSON.parse(rawJson) as unknown;
  if (!Array.isArray(parsed)) return [];
  const repoName = path.basename(repoPath);

  const items: PrItem[] = [];
  for (const row of parsed as GhPrRow[]) {
    if (typeof row.number !== "number" || !Number.isInteger(row.number) || row.number <= 0) {
      continue;
    }
    items.push({
      repoPath,
      repoName,
      number: row.number,
      title: typeof row.title === "string" ? row.title : `PR #${row.number}`,
      headRefName: typeof row.headRefName === "string" ? row.headRefName : "",
      authorLogin: typeof row.author?.login === "string" ? row.author.login : "unknown",
      url: typeof row.url === "string" ? row.url : "",
      updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : "",
      reviewDecision: typeof row.reviewDecision === "string" && row.reviewDecision ? row.reviewDecision : null,
    });
  }
  return items;
}

export async function listOpenPrs({
  roots,
}: RpcInput<typeof prsListRpc>): Promise<RpcOutput<typeof prsListRpc>> {
  const scannedRepos = await discoverGitRepos(roots);
  if (scannedRepos.length === 0) {
    return {
      prs: [],
      scannedRepos: [],
      warnings: ["No Git repositories found under configured project directories."],
    };
  }

  const prs: PrItem[] = [];
  const warnings: string[] = [];

  const concurrency = 4;
  for (let i = 0; i < scannedRepos.length; i += concurrency) {
    const batch = scannedRepos.slice(i, i + concurrency);
    const results = await Promise.all(
      batch.map(async (repoPath) => {
        try {
          const { stdout } = await runGh(repoPath, [
            "pr",
            "list",
            "--state",
            "open",
            "--json",
            "number,title,headRefName,author,url,updatedAt,reviewDecision",
            "--limit",
            "20",
          ]);
          return { repoPath, items: parseGhPrList(repoPath, stdout), warning: null as string | null };
        } catch (error) {
          const msg = formatExecError(error, "Failed to query gh pr list");
          const firstLine = msg.split(/\r?\n/)[0] || msg;
          return {
            repoPath,
            items: [] as PrItem[],
            warning: `${path.basename(repoPath)}: ${firstLine}`,
          };
        }
      }),
    );

    for (const result of results) {
      prs.push(...result.items);
      if (result.warning) {
        warnings.push(result.warning);
      }
    }
  }

  prs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return {
    prs,
    scannedRepos,
    warnings,
  };
}

function extractAgentIdFromOutput(stdout: string): string | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  for (const line of trimmed.split(/\r?\n/)) {
    const candidate = line.trim();
    if (!candidate.startsWith("{")) continue;
    try {
      const obj = JSON.parse(candidate) as Record<string, unknown>;
      if (typeof obj.agentId === "string" && obj.agentId) return obj.agentId;
      if (typeof obj.id === "string" && obj.id) return obj.id;
      const agentObj = obj.agent as Record<string, unknown> | undefined;
      if (agentObj && typeof agentObj.id === "string" && agentObj.id) return agentObj.id;
    } catch {
      // ignore non-JSON lines
    }
  }
  return null;
}

export async function checkoutPrWorktree({
  repoPath,
  prNumber,
  launchReviewAgent,
  provider,
}: RpcInput<typeof prsCheckoutWorktreeRpc>): Promise<RpcOutput<typeof prsCheckoutWorktreeRpc>> {
  let repoRoot: string;
  try {
    repoRoot = (await runGit(repoPath, ["rev-parse", "--show-toplevel"])).stdout.trim();
  } catch (error) {
    throw new Error(formatExecError(error, `Invalid Git repository: ${repoPath}`));
  }

  const worktreePath = `${repoRoot}-pr-${prNumber}`;
  const existed = existsSync(worktreePath);

  if (!existed) {
    try {
      await runGit(repoRoot, ["fetch", "origin"], { timeout: 30_000 });
    } catch {
      // Continue even if remote fetch fails or origin is named differently
    }
    try {
      await runGit(repoRoot, ["worktree", "add", "--detach", worktreePath, "HEAD"]);
    } catch (error) {
      throw new Error(formatExecError(error, `Failed to create worktree ${worktreePath}`));
    }
  }

  try {
    try {
      await runGh(worktreePath, ["pr", "checkout", String(prNumber)], 30_000);
    } catch {
      await runGh(worktreePath, ["pr", "checkout", String(prNumber), "--force"], 30_000);
    }
  } catch (error) {
    throw new Error(formatExecError(error, `Failed to checkout PR #${prNumber} in ${worktreePath}`));
  }

  let branch: string | null = null;
  try {
    branch = (await runGit(worktreePath, ["symbolic-ref", "--short", "HEAD"])).stdout.trim() || null;
  } catch {
    branch = null;
  }

  let agentId: string | null = null;
  let message = existed
    ? `Reused worktree ${worktreePath} and updated PR #${prNumber}.`
    : `Checked out PR #${prNumber} into ${worktreePath}.`;

  if (launchReviewAgent) {
    const selectedProvider = provider?.trim() || "claude";
    const prompt = [
      `Review PR #${prNumber} in ${worktreePath}${branch ? ` (branch ${branch})` : ""}.`,
      "Inspect the diff against the base branch, check tests and typechecks, and summarize findings or fixes needed.",
    ].join(" ");

    try {
      const paseoBin = resolvePaseoBin();
      const { stdout } = await execCommand(
        paseoBin,
        [
          "run",
          "--no-wait",
          "--json",
          "--provider",
          selectedProvider,
          "--cwd",
          worktreePath,
          "--title",
          `PR #${prNumber} Review`,
          prompt,
        ],
        { cwd: worktreePath, env: process.env, timeout: 30_000 },
      );
      agentId = extractAgentIdFromOutput(stdout);
      message += agentId
        ? ` Launched ${selectedProvider} agent (${agentId}).`
        : ` Launched ${selectedProvider} review agent.`;
    } catch (error) {
      message += ` Warning: failed to launch review agent (${formatExecError(error, "paseo run error")}).`;
    }
  }

  return {
    worktreePath,
    branch,
    agentId,
    message,
  };
}
