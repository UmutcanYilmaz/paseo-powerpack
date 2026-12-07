import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  createCheckpoint,
  forkWorktree,
  listCheckpoints,
  rewindCheckpoint,
} from "./server/checkpoints";
import { checkoutPrWorktree, listOpenPrs } from "./server/prs";
import {
  cancelWorkflowRun,
  cleanupWorkflows,
  listWorkflowRuns,
  startWorkflowRun,
} from "./server/workflows";
import {
  checkpointCreateRpc,
  checkpointForkWorktreeRpc,
  checkpointListRpc,
  checkpointRewindRpc,
} from "./shared/checkpoints";
import { prsCheckoutWorktreeRpc, prsListRpc } from "./shared/prs";
import {
  workflowsCancelRunRpc,
  workflowsListRunsRpc,
  workflowsStartRunRpc,
} from "./shared/workflows";

export default function contribute(server: PluginServerContext) {
  server.handle(checkpointCreateRpc, createCheckpoint);
  server.handle(checkpointListRpc, listCheckpoints);
  server.handle(checkpointRewindRpc, rewindCheckpoint);
  server.handle(checkpointForkWorktreeRpc, forkWorktree);

  server.handle(prsListRpc, listOpenPrs);
  server.handle(prsCheckoutWorktreeRpc, checkoutPrWorktree);

  server.handle(workflowsListRunsRpc, listWorkflowRuns);
  server.handle(workflowsStartRunRpc, startWorkflowRun);
  server.handle(workflowsCancelRunRpc, cancelWorkflowRun);

  return async () => {
    await cleanupWorkflows();
  };
}
