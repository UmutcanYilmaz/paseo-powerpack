import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const PrItemSchema = z.object({
  repoPath: z.string(),
  repoName: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  headRefName: z.string(),
  authorLogin: z.string(),
  url: z.string(),
  updatedAt: z.string(),
  reviewDecision: z.string().nullable(),
});

export type PrItem = z.infer<typeof PrItemSchema>;

export const prsListRpc = defineRpc({
  name: "powerpack.prs.list",
  input: z.object({
    roots: z.array(z.string()).optional(),
  }),
  output: z.object({
    prs: z.array(PrItemSchema),
    scannedRepos: z.array(z.string()),
    warnings: z.array(z.string()),
  }),
});

export const prsCheckoutWorktreeRpc = defineRpc({
  name: "powerpack.prs.checkout-worktree",
  input: z.object({
    repoPath: z.string().min(1),
    prNumber: z.number().int().positive(),
    launchReviewAgent: z.boolean().optional(),
    provider: z.string().min(1).optional(),
    forceResetBranch: z.boolean().optional(),
  }),
  output: z.object({
    worktreePath: z.string(),
    branch: z.string().nullable(),
    agentId: z.string().nullable(),
    requiresForceConfirmation: z.boolean(),
    message: z.string(),
  }),
});
