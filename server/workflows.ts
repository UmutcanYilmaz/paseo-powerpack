import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { spawnProcess, terminateProcess } from "@getpaseo/plugin/server";
import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  WORKFLOW_PRESETS,
  type WorkflowRun,
  type WorkflowStageRun,
  type WorkflowStageSpec,
  type workflowsCancelRunRpc,
  type workflowsListRunsRpc,
  type workflowsStartRunRpc,
} from "../shared/workflows";
import { resolvePaseoBin } from "./exec";

const STORE_PATH = path.join(os.homedir(), ".paseo", "powerpack-workflows.json");
const MAX_STAGE_OUTPUT_CHARS = 16_000;
const UPSTREAM_CONTEXT_CHARS = 4_000;

interface StoreFile {
  version: 1;
  runs: WorkflowRun[];
}

interface ActiveRunControl {
  cancelled: boolean;
  children: Set<ChildProcess>;
}

const activeRuns = new Map<string, ActiveRunControl>();
let runsCache: WorkflowRun[] | null = null;
let storeWriteChain: Promise<void> = Promise.resolve();

async function ensureLoaded(): Promise<WorkflowRun[]> {
  if (runsCache !== null) {
    return runsCache;
  }

  if (!existsSync(STORE_PATH)) {
    runsCache = [];
    return runsCache;
  }

  try {
    const raw = await readFile(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<StoreFile>;
    const rawRuns = Array.isArray(parsed.runs) ? parsed.runs : [];
    const now = new Date().toISOString();
    let changed = false;

    const normalized: WorkflowRun[] = rawRuns.map((run) => {
      const stages = Array.isArray(run.stages) ? run.stages : [];
      const fixedStages: WorkflowStageRun[] = stages.map((stage) => {
        if (stage.status === "running" || stage.status === "queued") {
          changed = true;
          return {
            ...stage,
            status: "failed",
            error: stage.error ?? "Interrupted by plugin restart",
            finishedAt: stage.finishedAt ?? now,
          };
        }
        return stage;
      });

      if (run.status === "running" || run.status === "queued") {
        changed = true;
        return {
          ...run,
          status: "failed",
          finishedAt: run.finishedAt ?? now,
          stages: fixedStages,
        };
      }
      return { ...run, stages: fixedStages };
    });

    runsCache = normalized;
    if (changed) {
      await persistRuns();
    }
  } catch (error) {
    console.error("[paseo-powerpack] Failed to read workflow store:", error);
    runsCache = [];
  }

  return runsCache;
}

function persistRuns(): Promise<void> {
  const snapshot: StoreFile = {
    version: 1,
    runs: (runsCache ?? []).slice(0, 100),
  };

  storeWriteChain = storeWriteChain
    .then(async () => {
      await mkdir(path.dirname(STORE_PATH), { recursive: true });
      const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmpPath, JSON.stringify(snapshot, null, 2), "utf8");
      await rename(tmpPath, STORE_PATH);
    })
    .catch((error) => {
      console.error("[paseo-powerpack] Failed to persist workflow store:", error);
    });

  return storeWriteChain;
}

function validateDagStages(stages: readonly WorkflowStageSpec[]): void {
  const byId = new Map<string, WorkflowStageSpec>();
  for (const stage of stages) {
    if (byId.has(stage.id)) {
      throw new Error(`Duplicate stage id: ${stage.id}`);
    }
    byId.set(stage.id, stage);
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();

  const dfs = (id: string) => {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`Cycle detected in workflow stages at "${id}"`);
    }
    const spec = byId.get(id);
    if (!spec) {
      throw new Error(`Unknown stage dependency "${id}"`);
    }
    visiting.add(id);
    for (const dep of spec.dependsOn) {
      if (!byId.has(dep)) {
        throw new Error(`Stage "${id}" depends on unknown stage "${dep}"`);
      }
      dfs(dep);
    }
    visiting.delete(id);
    visited.add(id);
  };

  for (const stage of stages) {
    dfs(stage.id);
  }
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n...[truncated]`;
}

function buildStagePrompt(run: WorkflowRun, stage: WorkflowStageRun): string {
  const parts: string[] = [
    `Workflow: ${run.title}`,
    `Stage: ${stage.title} (${stage.id})`,
    `Goal: ${run.goal}`,
    `Workspace: ${run.cwd}`,
    "",
    `Stage Instructions:\n${stage.prompt}`,
  ];

  if (stage.dependsOn.length > 0) {
    const stageMap = new Map(run.stages.map((item) => [item.id, item]));
    const upstreamBlocks: string[] = [];
    for (const depId of stage.dependsOn) {
      const dep = stageMap.get(depId);
      if (!dep) continue;
      const body = dep.output.trim() || "(no output captured)";
      upstreamBlocks.push(
        `--- Output from "${dep.title}" (${dep.provider}) ---\n${truncateText(body, UPSTREAM_CONTEXT_CHARS)}`,
      );
    }
    if (upstreamBlocks.length > 0) {
      parts.push("", "Upstream Stage Outputs:", ...upstreamBlocks);
    }
  }

  return parts.join("\n");
}

function parsePaseoRunOutput(stdout: string): { agentId: string | null; text: string } {
  const trimmed = stdout.trim();
  if (!trimmed) return { agentId: null, text: "" };

  let agentId: string | null = null;
  const textParts: string[] = [];

  for (const line of trimmed.split(/\r?\n/)) {
    const candidate = line.trim();
    if (!candidate) continue;
    if (candidate.startsWith("{")) {
      try {
        const obj = JSON.parse(candidate) as Record<string, unknown>;
        if (!agentId) {
          if (typeof obj.agentId === "string" && obj.agentId) agentId = obj.agentId;
          else if (typeof obj.id === "string" && obj.id) agentId = obj.id;
          else if (
            obj.agent &&
            typeof obj.agent === "object" &&
            typeof (obj.agent as Record<string, unknown>).id === "string"
          ) {
            agentId = (obj.agent as Record<string, unknown>).id as string;
          }
        }
        const extracted =
          (typeof obj.output === "string" && obj.output) ||
          (typeof obj.response === "string" && obj.response) ||
          (typeof obj.result === "string" && obj.result) ||
          (typeof obj.text === "string" && obj.text) ||
          (typeof obj.message === "string" && obj.message) ||
          "";
        if (extracted) {
          textParts.push(extracted);
        }
        continue;
      } catch {
        // treat as plain line
      }
    }
    textParts.push(line);
  }

  const combined = textParts.join("\n").trim() || trimmed;
  return {
    agentId,
    text: truncateText(combined, MAX_STAGE_OUTPUT_CHARS),
  };
}

async function runSingleStage(
  run: WorkflowRun,
  stage: WorkflowStageRun,
  control: ActiveRunControl,
): Promise<void> {
  if (control.cancelled) {
    stage.status = "failed";
    stage.error = "Cancelled by user";
    stage.finishedAt = new Date().toISOString();
    await persistRuns();
    return;
  }

  stage.status = "running";
  stage.startedAt = new Date().toISOString();
  stage.error = null;
  await persistRuns();

  const paseoBin = resolvePaseoBin();
  const fullPrompt = buildStagePrompt(run, stage);

  await new Promise<void>((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    const args = [
      "run",
      "--json",
      "--provider",
      stage.provider,
      ...(stage.model ? ["--model", stage.model] : []),
      ...(stage.mode ? ["--mode", stage.mode] : []),
      "--cwd",
      run.cwd,
      "--title",
      `${run.title}: ${stage.title}`,
      "--wait-timeout",
      "15m",
      fullPrompt,
    ];

    const child = spawnProcess(
      paseoBin,
      args,
      {
        cwd: run.cwd,
        env: process.env,
        stdio: "pipe",
      },
    );

    control.children.add(child);

    child.stdout.on("data", (chunk: Buffer | string) => {
      stdout += chunk.toString();
      if (stdout.length > 256_000) {
        stdout = stdout.slice(-256_000);
      }
    });

    child.stderr.on("data", (chunk: Buffer | string) => {
      stderr += chunk.toString();
      if (stderr.length > 64_000) {
        stderr = stderr.slice(-64_000);
      }
    });

    const finish = (code: number | null, errMessage?: string) => {
      if (settled) return;
      settled = true;
      control.children.delete(child);

      const parsed = parsePaseoRunOutput(stdout);
      if (parsed.agentId) {
        stage.agentId = parsed.agentId;
      }
      stage.finishedAt = new Date().toISOString();

      if (control.cancelled) {
        stage.status = "failed";
        stage.error = "Cancelled by user";
        stage.output = parsed.text;
      } else if (errMessage) {
        stage.status = "failed";
        stage.error = errMessage;
        stage.output = parsed.text;
      } else if (code === 0) {
        stage.status = "completed";
        stage.output = parsed.text || "Stage completed with no stdout output.";
        stage.error = null;
      } else {
        stage.status = "failed";
        stage.output = parsed.text;
        stage.error =
          stderr.trim() ||
          `paseo run exited with code ${code ?? "unknown"}`;
      }

      void persistRuns().finally(resolve);
    };

    child.on("error", (err) => {
      finish(1, err.message);
    });

    child.on("close", (code) => {
      finish(code);
    });
  });
}

async function executeWorkflowRun(run: WorkflowRun, control: ActiveRunControl): Promise<void> {
  try {
    const runningPromises = new Map<string, Promise<string>>();

    while (!control.cancelled) {
      const stageMap = new Map(run.stages.map((s) => [s.id, s]));
      let stateMutated = false;

      for (const stage of run.stages) {
        if (stage.status !== "queued") continue;

        const deps = stage.dependsOn.map((id) => stageMap.get(id));
        if (deps.some((dep) => !dep || dep.status === "failed")) {
          stage.status = "failed";
          stage.error = "Skipped because an upstream dependency failed";
          stage.finishedAt = new Date().toISOString();
          stateMutated = true;
          continue;
        }

        const ready = deps.every((dep) => dep && dep.status === "completed");
        if (ready && !runningPromises.has(stage.id)) {
          const promise = runSingleStage(run, stage, control).then(() => stage.id);
          runningPromises.set(stage.id, promise);
        }
      }

      if (stateMutated) {
        await persistRuns();
      }

      if (runningPromises.size === 0) {
        break;
      }

      const finishedId = await Promise.race(runningPromises.values());
      runningPromises.delete(finishedId);
    }

    if (control.cancelled) {
      const now = new Date().toISOString();
      for (const stage of run.stages) {
        if (stage.status === "queued" || stage.status === "running") {
          stage.status = "failed";
          stage.error = "Cancelled by user";
          stage.finishedAt = stage.finishedAt ?? now;
        }
      }
      run.status = "failed";
    } else {
      const anyFailed = run.stages.some((stage) => stage.status !== "completed");
      run.status = anyFailed ? "failed" : "completed";
    }
    run.finishedAt = new Date().toISOString();
    await persistRuns();
  } finally {
    activeRuns.delete(run.id);
  }
}

export async function listWorkflowRuns({
  cwd,
}: RpcInput<typeof workflowsListRunsRpc>): Promise<RpcOutput<typeof workflowsListRunsRpc>> {
  const runs = await ensureLoaded();
  const filtered = cwd
    ? runs.filter((run) => run.cwd === cwd)
    : runs;
  return {
    runs: [...filtered].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export async function startWorkflowRun({
  presetId,
  title,
  goal,
  cwd,
  stages,
}: RpcInput<typeof workflowsStartRunRpc>): Promise<RpcOutput<typeof workflowsStartRunRpc>> {
  const runs = await ensureLoaded();
  const preset = WORKFLOW_PRESETS.find((item) => item.id === presetId);

  const stageSpecs: readonly WorkflowStageSpec[] = stages?.length
    ? stages
    : preset?.stages ?? [];

  if (stageSpecs.length === 0) {
    throw new Error(`Unknown workflow preset "${presetId}" and no custom stages provided`);
  }

  validateDagStages(stageSpecs);

  const trimmedCwd = cwd.trim();
  const resolvedCwd =
    trimmedCwd === "~"
      ? os.homedir()
      : trimmedCwd.startsWith("~/")
        ? path.join(os.homedir(), trimmedCwd.slice(2))
        : trimmedCwd;

  const run: WorkflowRun = {
    id: `wf-${Date.now()}-${randomUUID().slice(0, 8)}`,
    presetId,
    title: title?.trim() || preset?.title || "Custom Workflow",
    goal: goal.trim(),
    cwd: resolvedCwd,
    status: "running",
    createdAt: new Date().toISOString(),
    finishedAt: null,
    stages: stageSpecs.map((spec) => ({
      id: spec.id,
      title: spec.title,
      provider: spec.provider,
      model: spec.model ?? null,
      mode: spec.mode ?? null,
      prompt: spec.prompt,
      dependsOn: [...spec.dependsOn],
      status: "queued",
      agentId: null,
      output: "",
      error: null,
      startedAt: null,
      finishedAt: null,
    })),
  };

  runs.unshift(run);
  await persistRuns();

  const control: ActiveRunControl = {
    cancelled: false,
    children: new Set(),
  };
  activeRuns.set(run.id, control);
  void executeWorkflowRun(run, control);

  return { run };
}

export async function cancelWorkflowRun({
  runId,
}: RpcInput<typeof workflowsCancelRunRpc>): Promise<RpcOutput<typeof workflowsCancelRunRpc>> {
  const runs = await ensureLoaded();
  const run = runs.find((item) => item.id === runId);
  if (!run) {
    throw new Error(`Workflow run not found: ${runId}`);
  }

  const control = activeRuns.get(runId);
  if (control) {
    control.cancelled = true;
    await Promise.all(
      [...control.children].map((child) =>
        terminateProcess(child).catch(() => undefined),
      ),
    );
  }

  const now = new Date().toISOString();
  for (const stage of run.stages) {
    if (stage.status === "queued" || stage.status === "running") {
      stage.status = "failed";
      stage.error = "Cancelled by user";
      stage.finishedAt = stage.finishedAt ?? now;
    }
  }
  run.status = "failed";
  run.finishedAt = run.finishedAt ?? now;
  await persistRuns();

  return { run };
}

export async function cleanupWorkflows(): Promise<void> {
  const entries = [...activeRuns.values()];
  for (const control of entries) {
    control.cancelled = true;
    await Promise.all(
      [...control.children].map((child) =>
        terminateProcess(child).catch(() => undefined),
      ),
    );
  }
}
