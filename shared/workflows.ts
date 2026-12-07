import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const WORKFLOW_PROVIDERS = [
  "antigravity",
  "claude",
  "codex",
  "mistral-vibe",
  "opencode-acp",
] as const;

export const WorkflowProviderSchema = z.enum(WORKFLOW_PROVIDERS);
export type WorkflowProvider = z.infer<typeof WorkflowProviderSchema>;

export const WorkflowStageStatusSchema = z.enum([
  "queued",
  "running",
  "completed",
  "failed",
]);
export type WorkflowStageStatus = z.infer<typeof WorkflowStageStatusSchema>;

export const WorkflowStageSpecSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  provider: WorkflowProviderSchema,
  model: z.string().optional(),
  mode: z.string().optional(),
  prompt: z.string().min(1),
  dependsOn: z.array(z.string()).default([]),
});
export type WorkflowStageSpec = z.infer<typeof WorkflowStageSpecSchema>;

export const WorkflowStageRunSchema = z.object({
  id: z.string(),
  title: z.string(),
  provider: WorkflowProviderSchema,
  model: z.string().nullable().optional(),
  mode: z.string().nullable().optional(),
  prompt: z.string(),
  dependsOn: z.array(z.string()),
  status: WorkflowStageStatusSchema,
  agentId: z.string().nullable(),
  output: z.string(),
  error: z.string().nullable(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
});
export type WorkflowStageRun = z.infer<typeof WorkflowStageRunSchema>;

export const WorkflowRunSchema = z.object({
  id: z.string(),
  presetId: z.string(),
  title: z.string(),
  goal: z.string(),
  cwd: z.string(),
  status: WorkflowStageStatusSchema,
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  stages: z.array(WorkflowStageRunSchema),
});
export type WorkflowRun = z.infer<typeof WorkflowRunSchema>;

export interface WorkflowPresetDefinition {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly stages: readonly WorkflowStageSpec[];
}

export const WORKFLOW_PRESETS: readonly WorkflowPresetDefinition[] = [
  {
    id: "committee-debate-build-qa",
    title: "Committee Debate (Claude + Antigravity) -> Worktree Build -> QA Review",
    description:
      "Runs Claude and Antigravity in parallel to debate architecture, builds in a worktree, then runs QA verification.",
    stages: [
      {
        id: "debate-claude",
        title: "Architecture Debate (Claude)",
        provider: "claude",
        prompt:
          "Analyze the goal below, propose a concrete implementation plan, identify edge cases, and list verification steps. Keep your proposal concise and actionable.",
        dependsOn: [],
      },
      {
        id: "debate-antigravity",
        title: "Architecture Debate (Antigravity)",
        provider: "antigravity",
        prompt:
          "Critique and propose an implementation approach for the goal below, focusing on reliability, modularity, and potential pitfalls. Keep your proposal concise.",
        dependsOn: [],
      },
      {
        id: "worktree-build",
        title: "Worktree Build",
        provider: "claude",
        prompt:
          "Synthesize the upstream debate proposals and implement the solution cleanly in this repository (or a dedicated worktree if appropriate). Run typechecks/tests and summarize all changed files and test results.",
        dependsOn: ["debate-claude", "debate-antigravity"],
      },
      {
        id: "qa-review",
        title: "QA Review",
        provider: "antigravity",
        prompt:
          "Review the implementation from the Worktree Build stage. Verify correctness, edge cases, typechecks/tests, and report pass/fail findings.",
        dependsOn: ["worktree-build"],
      },
    ],
  },
  {
    id: "fast-implement-dual-review",
    title: "Fast Implement -> Dual Review (Security + QA)",
    description:
      "Implements the change quickly first, then runs Security Review and QA Review in parallel.",
    stages: [
      {
        id: "fast-implement",
        title: "Fast Implement",
        provider: "antigravity",
        prompt:
          "Implement the requested goal directly and cleanly in the workspace. Run relevant checks and summarize what changed.",
        dependsOn: [],
      },
      {
        id: "security-review",
        title: "Security Review",
        provider: "claude",
        prompt:
          "Perform a focused security review of the recent changes against the goal: check auth, input validation, path traversal, command injection, and secret handling.",
        dependsOn: ["fast-implement"],
      },
      {
        id: "qa-review",
        title: "QA Review",
        provider: "mistral-vibe",
        prompt:
          "Perform a QA review of the recent changes against the goal: verify edge cases, error handling, tests, and regressions.",
        dependsOn: ["fast-implement"],
      },
    ],
  },
  {
    id: "multi-agent-plan-build-dual-qa",
    title: "Claude Plan -> Implementation -> Dual QA (Codex + Vibe)",
    description:
      "Claude Code decomposes the architecture plan, executes implementation, then runs Codex and Mistral Vibe reviews in parallel.",
    stages: [
      {
        id: "claude-plan",
        title: "Architecture Plan (Claude)",
        provider: "claude",
        mode: "plan",
        prompt:
          "Decompose the goal into a concrete architecture, target files, edge cases, and acceptance checks.",
        dependsOn: [],
      },
      {
        id: "implement-exec",
        title: "Implementation & Build",
        provider: "claude",
        prompt:
          "Execute the upstream architecture plan cleanly in the workspace and verify all builds and tests.",
        dependsOn: ["claude-plan"],
      },
      {
        id: "codex-qa",
        title: "Code & Regression QA (Codex)",
        provider: "codex",
        prompt:
          "Audit the implementation for regressions, type safety, and edge cases. Summarize pass/fail verification.",
        dependsOn: ["implement-exec"],
      },
      {
        id: "vibe-review",
        title: "Security & Cleanliness Review (Mistral Vibe)",
        provider: "mistral-vibe",
        prompt:
          "Inspect recent changes for secret handling, error paths, and cleanliness against the goal.",
        dependsOn: ["implement-exec"],
      },
    ],
  },
];

export const workflowsListRunsRpc = defineRpc({
  name: "powerpack.workflows.list-runs",
  input: z.object({
    cwd: z.string().optional(),
  }),
  output: z.object({
    runs: z.array(WorkflowRunSchema),
  }),
});

export const workflowsStartRunRpc = defineRpc({
  name: "powerpack.workflows.start-run",
  input: z.object({
    presetId: z.string().min(1),
    title: z.string().optional(),
    goal: z.string().min(1),
    cwd: z.string().min(1),
    stages: z.array(WorkflowStageSpecSchema).min(1).optional(),
  }),
  output: z.object({
    run: WorkflowRunSchema,
  }),
});

export const workflowsCancelRunRpc = defineRpc({
  name: "powerpack.workflows.cancel-run",
  input: z.object({
    runId: z.string().min(1),
  }),
  output: z.object({
    run: WorkflowRunSchema,
  }),
});
