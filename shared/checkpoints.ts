import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const CheckpointEntrySchema = z.object({
  ref: z.string(),
  sha: z.string(),
  timestamp: z.number(),
  label: z.string(),
  subject: z.string(),
});

export type CheckpointEntry = z.infer<typeof CheckpointEntrySchema>;

export const checkpointCreateRpc = defineRpc({
  name: "powerpack.checkpoint.create",
  input: z.object({
    cwd: z.string().min(1),
    label: z.string().optional(),
  }),
  output: CheckpointEntrySchema,
});

export const checkpointListRpc = defineRpc({
  name: "powerpack.checkpoint.list",
  input: z.object({
    cwd: z.string().min(1),
  }),
  output: z.object({
    checkpoints: z.array(CheckpointEntrySchema),
    repoRoot: z.string().nullable(),
    headBranch: z.string().nullable(),
    error: z.string().optional(),
  }),
});

export const checkpointRewindRpc = defineRpc({
  name: "powerpack.checkpoint.rewind",
  input: z.object({
    cwd: z.string().min(1),
    ref: z.string().min(1),
  }),
  output: z.object({
    restoredRef: z.string(),
    backupRef: z.string(),
    backupSha: z.string(),
  }),
});

export const checkpointForkWorktreeRpc = defineRpc({
  name: "powerpack.checkpoint.fork-worktree",
  input: z.object({
    cwd: z.string().min(1),
    ref: z.string().optional(),
    branchSlug: z.string().min(1),
  }),
  output: z.object({
    worktreePath: z.string(),
    branch: z.string(),
    baseRef: z.string(),
  }),
});
