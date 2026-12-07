import { execCommand } from "@getpaseo/plugin/server";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const GIT_SAFE_ARGS = [
  "-c",
  "core.fsmonitor=false",
  "-c",
  "safe.bareRepository=explicit",
];

export interface CommandOutput {
  stdout: string;
  stderr: string;
}

export function formatExecError(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const err = error as { stderr?: unknown; stdout?: unknown; message?: unknown };
    const stderr = typeof err.stderr === "string" ? err.stderr.trim() : "";
    const stdout = typeof err.stdout === "string" ? err.stdout.trim() : "";
    const msg = typeof err.message === "string" ? err.message.trim() : "";
    return stderr || stdout || msg || fallback;
  }
  return typeof error === "string" ? error : fallback;
}

export async function runGit(
  cwd: string,
  args: string[],
  options?: { env?: NodeJS.ProcessEnv; timeout?: number },
): Promise<CommandOutput> {
  return execCommand("git", [...GIT_SAFE_ARGS, ...args], {
    cwd,
    env: options?.env ? { ...process.env, ...options.env } : process.env,
    timeout: options?.timeout ?? 30_000,
    maxBuffer: 16 * 1024 * 1024,
  });
}

export async function runGh(
  cwd: string,
  args: string[],
  timeout = 20_000,
): Promise<CommandOutput> {
  return execCommand("gh", args, {
    cwd,
    env: process.env,
    timeout,
    maxBuffer: 8 * 1024 * 1024,
  });
}

export function resolvePaseoBin(): string {
  const home = homedir();
  const candidates = [
    process.env.PASEO_BIN,
    path.join(home, ".local", "share", "pnpm", "bin", "paseo"),
    path.join(home, ".local", "bin", "paseo"),
    "/opt/homebrew/bin/paseo",
    "/usr/local/bin/paseo",
  ].filter((value): value is string => Boolean(value));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return "paseo";
}
