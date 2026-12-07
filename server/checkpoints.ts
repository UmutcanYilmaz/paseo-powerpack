import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  checkpointCreateRpc,
  checkpointForkWorktreeRpc,
  checkpointListRpc,
  checkpointRewindRpc,
} from "../shared/checkpoints";
import { formatExecError, runGit } from "./exec";

const CHECKPOINT_REF_PREFIX = "refs/paseo-checkpoints/";
const CHECKPOINT_SUBJECT_PREFIX = "[paseo-checkpoint] ";

function sanitizeSlug(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return fallback;
  }
  return cleaned.replace(/\.\.+/g, "-");
}

async function resolveRepoRoot(cwd: string): Promise<string> {
  const { stdout } = await runGit(cwd, ["rev-parse", "--show-toplevel"]);
  const root = stdout.trim();
  if (!root) {
    throw new Error(`Unable to locate Git repository root for ${cwd}`);
  }
  return root;
}

async function resolveHeadSha(repoRoot: string): Promise<string | null> {
  try {
    const { stdout } = await runGit(repoRoot, ["rev-parse", "--verify", "HEAD"]);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function resolveHeadBranch(repoRoot: string): Promise<string | null> {
  try {
    const { stdout } = await runGit(repoRoot, ["symbolic-ref", "--short", "HEAD"]);
    return stdout.trim() || null;
  } catch {
    try {
      const { stdout } = await runGit(repoRoot, ["rev-parse", "--short", "HEAD"]);
      return stdout.trim() ? `detached@${stdout.trim()}` : null;
    } catch {
      return null;
    }
  }
}

async function refExists(repoRoot: string, ref: string): Promise<boolean> {
  try {
    await runGit(repoRoot, ["show-ref", "--verify", "--quiet", ref]);
    return true;
  } catch {
    return false;
  }
}

async function allocateCheckpointRef(repoRoot: string, epoch: number, slug: string): Promise<string> {
  const base = `${CHECKPOINT_REF_PREFIX}${epoch}-${slug}`;
  if (!(await refExists(repoRoot, base))) {
    return base;
  }
  for (let suffix = 2; suffix < 100; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!(await refExists(repoRoot, candidate))) {
      return candidate;
    }
  }
  return `${base}-${Date.now()}`;
}

async function hasGitIdentity(repoRoot: string): Promise<boolean> {
  try {
    const name = (await runGit(repoRoot, ["config", "user.name"])).stdout.trim();
    const email = (await runGit(repoRoot, ["config", "user.email"])).stdout.trim();
    return Boolean(name && email);
  } catch {
    return false;
  }
}

export async function createCheckpoint({
  cwd,
  label,
}: RpcInput<typeof checkpointCreateRpc>): Promise<RpcOutput<typeof checkpointCreateRpc>> {
  const repoRoot = await resolveRepoRoot(cwd);
  const cleanLabel = (label ?? "").trim() || "snapshot";
  const slug = sanitizeSlug(cleanLabel, "snapshot");
  const epoch = Math.floor(Date.now() / 1000);
  const ref = await allocateCheckpointRef(repoRoot, epoch, slug);
  const subject = `${CHECKPOINT_SUBJECT_PREFIX}${cleanLabel}`;

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "paseo-cp-"));
  const tmpIndex = path.join(tmpDir, "index");

  try {
    const indexEnv: NodeJS.ProcessEnv = { GIT_INDEX_FILE: tmpIndex };
    const headSha = await resolveHeadSha(repoRoot);

    if (headSha) {
      await runGit(repoRoot, ["read-tree", headSha], { env: indexEnv });
    }
    await runGit(repoRoot, ["add", "-A"], { env: indexEnv });

    const treeSha = (
      await runGit(repoRoot, ["write-tree"], { env: indexEnv })
    ).stdout.trim();
    if (!treeSha) {
      throw new Error("git write-tree returned an empty tree SHA");
    }

    const identityArgs = (await hasGitIdentity(repoRoot))
      ? []
      : ["-c", "user.name=Paseo Powerpack", "-c", "user.email=powerpack@paseo.local"];

    const commitArgs = [...identityArgs, "commit-tree", treeSha];
    if (headSha) {
      commitArgs.push("-p", headSha);
    }
    commitArgs.push("-m", subject);

    const commitSha = (await runGit(repoRoot, commitArgs)).stdout.trim();
    if (!commitSha) {
      throw new Error("git commit-tree returned an empty commit SHA");
    }

    await runGit(repoRoot, ["update-ref", ref, commitSha]);

    return {
      ref,
      sha: commitSha,
      timestamp: epoch,
      label: cleanLabel,
      subject,
    };
  } catch (error) {
    throw new Error(formatExecError(error, "Failed to create Git checkpoint"));
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

export async function listCheckpoints({
  cwd,
}: RpcInput<typeof checkpointListRpc>): Promise<RpcOutput<typeof checkpointListRpc>> {
  let repoRoot: string;
  try {
    repoRoot = await resolveRepoRoot(cwd);
  } catch (error) {
    return {
      checkpoints: [],
      repoRoot: null,
      headBranch: null,
      error: formatExecError(error, "Not a Git repository"),
    };
  }

  const headBranch = await resolveHeadBranch(repoRoot);
  const { stdout } = await runGit(repoRoot, [
    "for-each-ref",
    "--sort=-creatordate",
    "--format=%(refname)%09%(objectname)%09%(creatordate:unix)%09%(contents:subject)",
    CHECKPOINT_REF_PREFIX,
  ]);

  const checkpoints = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [ref = "", sha = "", rawTs = "0", ...subjectParts] = line.split("\t");
      const subject = subjectParts.join("\t");
      const refSuffix = ref.startsWith(CHECKPOINT_REF_PREFIX)
        ? ref.slice(CHECKPOINT_REF_PREFIX.length)
        : ref;
      const match = /^(\d+)-(.+)$/.exec(refSuffix);
      const parsedEpoch = match ? Number.parseInt(match[1], 10) : Number.parseInt(rawTs, 10);
      const timestamp = Number.isFinite(parsedEpoch) ? parsedEpoch : 0;
      const label = subject.startsWith(CHECKPOINT_SUBJECT_PREFIX)
        ? subject.slice(CHECKPOINT_SUBJECT_PREFIX.length)
        : match?.[2] ?? refSuffix;

      return {
        ref,
        sha,
        timestamp,
        label,
        subject,
      };
    })
    .sort((a, b) => b.timestamp - a.timestamp);

  return {
    checkpoints,
    repoRoot,
    headBranch,
  };
}

export async function rewindCheckpoint({
  cwd,
  ref,
}: RpcInput<typeof checkpointRewindRpc>): Promise<RpcOutput<typeof checkpointRewindRpc>> {
  const repoRoot = await resolveRepoRoot(cwd);
  if (!ref.startsWith(CHECKPOINT_REF_PREFIX)) {
    throw new Error(`Invalid checkpoint ref: ${ref}`);
  }

  try {
    await runGit(repoRoot, ["rev-parse", "--verify", `${ref}^{commit}`]);
  } catch (error) {
    throw new Error(formatExecError(error, `Checkpoint ref not found: ${ref}`));
  }

  const backup = await createCheckpoint({
    cwd: repoRoot,
    label: "auto-before-rewind",
  });

  try {
    const treeFiles = (
      await runGit(repoRoot, ["ls-tree", "-r", "--name-only", ref])
    ).stdout.trim();
    if (treeFiles) {
      await runGit(repoRoot, ["checkout", ref, "--", "."]);
    }
  } catch (error) {
    throw new Error(formatExecError(error, `Failed to rewind files from ${ref}`));
  }

  return {
    restoredRef: ref,
    backupRef: backup.ref,
    backupSha: backup.sha,
  };
}

export async function forkWorktree({
  cwd,
  ref,
  branchSlug,
}: RpcInput<typeof checkpointForkWorktreeRpc>): Promise<
  RpcOutput<typeof checkpointForkWorktreeRpc>
> {
  const repoRoot = await resolveRepoRoot(cwd);
  const slug = sanitizeSlug(branchSlug, "");
  if (!slug) {
    throw new Error("Branch slug must contain at least one alphanumeric character");
  }

  const baseRef = ref?.trim() || "HEAD";
  try {
    await runGit(repoRoot, ["rev-parse", "--verify", `${baseRef}^{commit}`]);
  } catch (error) {
    throw new Error(formatExecError(error, `Invalid base ref: ${baseRef}`));
  }

  const parentDir = path.dirname(repoRoot);
  const repoName = path.basename(repoRoot);
  const worktreePath = path.join(parentDir, `${repoName}-fork-${slug}`);
  const branch = `fork/${slug}`;

  try {
    await runGit(repoRoot, ["worktree", "add", "-b", branch, worktreePath, baseRef]);
  } catch (error) {
    throw new Error(formatExecError(error, `Failed to create worktree at ${worktreePath}`));
  }

  return {
    worktreePath,
    branch,
    baseRef,
  };
}
