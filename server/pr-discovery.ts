import { existsSync, realpathSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { PrItem } from "../shared/prs";
import { formatExecError, runGh } from "./exec";

const GhPrRowSchema = z.object({
  number: z.number().int().positive(),
  title: z.string().optional(),
  headRefName: z.string().optional(),
  author: z.object({ login: z.string().optional() }).nullable().optional(),
  url: z.string().optional(),
  updatedAt: z.string().optional(),
  reviewDecision: z.string().nullable().optional(),
});

function defaultProjectRoots(): string[] {
  const home = os.homedir();
  const envRoots = (process.env.PASEO_PROJECTS_DIRS ?? "")
    .split(path.delimiter)
    .map((dir) => dir.trim())
    .filter(Boolean);
  return [...envRoots, path.join(home, "Projects"), path.join(home, "projects")];
}

async function isGitDir(dirPath: string): Promise<boolean> {
  try {
    await stat(path.join(dirPath, ".git"));
    return true;
  } catch {
    return false;
  }
}

async function recordRepoCandidate(candidate: string, seen: Set<string>, repos: string[]) {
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
}

async function scanRootDirectory(root: string, seen: Set<string>, repos: string[]) {
  if (!existsSync(root)) return;
  await recordRepoCandidate(root, seen, repos);

  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    if (entry.name.startsWith(".")) continue;
    await recordRepoCandidate(path.join(root, entry.name), seen, repos);
  }
}

export async function discoverGitRepos(customRoots?: string[]): Promise<string[]> {
  const roots = customRoots?.length ? customRoots : defaultProjectRoots();
  const seen = new Set<string>();
  const repos: string[] = [];

  for (const root of roots) {
    await scanRootDirectory(root, seen, repos);
  }

  return repos.sort((a, b) => a.localeCompare(b));
}

export function parseJsonUnknown(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function parseGhPrList(repoPath: string, rawJson: string): PrItem[] {
  const parsed = z.array(z.unknown()).safeParse(parseJsonUnknown(rawJson));
  if (!parsed.success) return [];

  const repoName = path.basename(repoPath);
  const items: PrItem[] = [];

  for (const rawRow of parsed.data) {
    const row = GhPrRowSchema.safeParse(rawRow);
    if (!row.success) continue;
    const data = row.data;
    items.push({
      repoPath,
      repoName,
      number: data.number,
      title: data.title ?? `PR #${data.number}`,
      headRefName: data.headRefName ?? "",
      authorLogin: data.author?.login ?? "unknown",
      url: data.url ?? "",
      updatedAt: data.updatedAt ?? "",
      reviewDecision: data.reviewDecision ? data.reviewDecision : null,
    });
  }
  return items;
}

export async function queryRepoOpenPrs(repoPath: string) {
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
    return { items: parseGhPrList(repoPath, stdout), warning: null };
  } catch (error) {
    const msg = formatExecError(error, "Failed to query gh pr list");
    const firstLine = msg.split(/\r?\n/).at(0) || msg;
    return { items: [] as PrItem[], warning: `${path.basename(repoPath)}: ${firstLine}` };
  }
}
