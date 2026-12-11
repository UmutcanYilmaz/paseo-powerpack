import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { execCommand } from "@getpaseo/plugin/server";
import { existsSync } from "node:fs";
import { z } from "zod";
import type { PrItem, prsCheckoutWorktreeRpc, prsListRpc } from "../shared/prs";
import { formatExecError, resolvePaseoBin, runGh, runGit } from "./exec";
import { discoverGitRepos, parseJsonUnknown, queryRepoOpenPrs } from "./pr-discovery";

const PaseoRunJsonSchema = z.object({
  agentId: z.string().min(1).optional(),
  id: z.string().min(1).optional(),
  agent: z.object({ id: z.string().min(1).optional() }).optional(),
});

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
    const results = await Promise.all(batch.map(queryRepoOpenPrs));
    for (const result of results) {
      prs.push(...result.items);
      if (result.warning) warnings.push(result.warning);
    }
  }

  prs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { prs, scannedRepos, warnings };
}

function extractAgentIdFromOutput(stdout: string): string | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;

  for (const line of trimmed.split(/\r?\n/)) {
    const candidate = line.trim();
    if (!candidate.startsWith("{")) continue;
    const parsed = PaseoRunJsonSchema.safeParse(parseJsonUnknown(candidate));
    if (!parsed.success) continue;
    const id = parsed.data.agentId ?? parsed.data.id ?? parsed.data.agent?.id;
    if (id) return id;
  }
  return null;
}

async function readCurrentBranch(worktreePath: string): Promise<string | null> {
  try {
    const branch = (await runGit(worktreePath, ["symbolic-ref", "--short", "HEAD"])).stdout.trim();
    return branch || null;
  } catch {
    return null;
  }
}

async function ensureWorktreeExists(repoRoot: string, worktreePath: string): Promise<void> {
  try {
    await runGit(repoRoot, ["fetch", "origin"], { timeout: 30_000 });
  } catch {
    // Continue even if remote fetch fails or origin uses a custom remote name
  }
  try {
    await runGit(repoRoot, ["worktree", "add", "--detach", worktreePath, "HEAD"]);
  } catch (error) {
    throw new Error(formatExecError(error, `Failed to create worktree ${worktreePath}`));
  }
}

async function startReviewAgentInWorktree(
  worktreePath: string,
  prNumber: number,
  branch: string | null,
  provider?: string,
): Promise<{ agentId: string | null; note: string }> {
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
    const agentId = extractAgentIdFromOutput(stdout);
    const note = agentId
      ? ` Launched ${selectedProvider} agent (${agentId}).`
      : ` Launched ${selectedProvider} review agent.`;
    return { agentId, note };
  } catch (error) {
    return {
      agentId: null,
      note: ` Warning: failed to launch review agent (${formatExecError(error, "paseo run error")}).`,
    };
  }
}

export async function checkoutPrWorktree({
  repoPath,
  prNumber,
  launchReviewAgent,
  provider,
  forceResetBranch,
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
    await ensureWorktreeExists(repoRoot, worktreePath);
  }

  if (forceResetBranch === true) {
    try {
      await runGh(worktreePath, ["pr", "checkout", String(prNumber), "--force"], 30_000);
    } catch (error) {
      throw new Error(
        formatExecError(error, `Failed to force-checkout PR #${prNumber} in ${worktreePath}`),
      );
    }
  } else {
    try {
      await runGh(worktreePath, ["pr", "checkout", String(prNumber)], 30_000);
    } catch (error) {
      const currentBranch = await readCurrentBranch(worktreePath);
      return {
        worktreePath,
        branch: currentBranch,
        agentId: null,
        requiresForceConfirmation: true,
        message: formatExecError(
          error,
          `Ordinary checkout of PR #${prNumber} failed in ${worktreePath}`,
        ),
      };
    }
  }

  const branch = await readCurrentBranch(worktreePath);
  let agentId: string | null = null;
  let message = existed
    ? `Reused worktree ${worktreePath} and updated PR #${prNumber}.`
    : `Checked out PR #${prNumber} into ${worktreePath}.`;

  if (launchReviewAgent) {
    const launched = await startReviewAgentInWorktree(worktreePath, prNumber, branch, provider);
    agentId = launched.agentId;
    message += launched.note;
  }

  return {
    worktreePath,
    branch,
    agentId,
    requiresForceConfirmation: false,
    message,
  };
}
