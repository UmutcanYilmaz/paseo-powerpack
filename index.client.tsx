import type {
  PluginClientContext,
  PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { CheckpointsPanel } from "./client/CheckpointsPanel";
import { PrInboxScreen } from "./client/PrInboxScreen";
import { WorkflowsPanel, WorkflowsScreen } from "./client/WorkflowsScreen";
import {
  checkpointCreateRpc,
  checkpointForkWorktreeRpc,
  checkpointListRpc,
  checkpointRewindRpc,
} from "./shared/checkpoints";

function PrInboxSidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="GitPullRequest"
      active={currentScreen?.screenId === "pr-inbox"}
      onPress={() => openScreen({ screenId: "pr-inbox" })}
    />
  );
}

function WorkflowsSidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="Workflow"
      active={currentScreen?.screenId === "workflows"}
      onPress={() => openScreen({ screenId: "workflows" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({
    id: "checkpoints",
    title: "Checkpoints & Fork",
    icon: "GitBranch",
    Component: CheckpointsPanel,
  });

  client.addSlashCommand({
    name: "checkpoint",
    description: "Create a non-destructive Git checkpoint snapshot",
    argumentHint: "[label]",
    context: "workspace",
    async onSubmit({ rpc, workspace, args, openPanel }) {
      await rpc(checkpointCreateRpc, {
        cwd: workspace.directory,
        label: args.trim() || undefined,
      });
      openPanel("checkpoints");
    },
  });

  client.addSlashCommand({
    name: "rewind-checkpoint",
    description: "Rewind workspace files to a saved checkpoint ref or label",
    argumentHint: "[ref-or-label]",
    context: "workspace",
    async onSubmit({ rpc, workspace, args, openPanel }) {
      const target = args.trim();
      if (target) {
        let ref = target;
        if (!ref.startsWith("refs/paseo-checkpoints/")) {
          const listed = await rpc(checkpointListRpc, { cwd: workspace.directory });
          const matched = listed.checkpoints.find(
            (cp) => cp.label === target || cp.ref.includes(target) || cp.sha.startsWith(target),
          );
          if (matched) {
            ref = matched.ref;
          }
        }
        if (ref.startsWith("refs/paseo-checkpoints/")) {
          await rpc(checkpointRewindRpc, { cwd: workspace.directory, ref });
        }
      }
      openPanel("checkpoints");
    },
  });

  client.addSlashCommand({
    name: "fork-worktree",
    description: "Fork a sibling Git worktree from HEAD or a checkpoint ref",
    argumentHint: "<branch-slug> [ref]",
    context: "workspace",
    async onSubmit({ rpc, paseo, workspace, args, openPanel }) {
      const tokens = args.trim().split(/\s+/).filter(Boolean);
      const branchSlug = tokens[0] || `fork-${Math.floor(Date.now() / 1000)}`;
      const ref = tokens[1];
      const forked = await rpc(checkpointForkWorktreeRpc, {
        cwd: workspace.directory,
        branchSlug,
        ref,
      });
      try {
        await paseo.workspaces.open({ cwd: forked.worktreePath });
      } catch {
        openPanel("checkpoints");
      }
    },
  });

  client.addCommandCenterItem({
    id: "powerpack-open-checkpoints",
    title: "Checkpoints & Fork: Open Panel",
    icon: "GitBranch",
    keywords: ["checkpoint", "rewind", "fork", "snapshot"],
    context: "workspace",
    onSelect({ openPanel }) {
      openPanel("checkpoints");
    },
  });

  client.addCommandCenterItem({
    id: "powerpack-create-checkpoint",
    title: "Checkpoints & Fork: Create Snapshot",
    icon: "Plus",
    keywords: ["checkpoint", "snapshot", "save"],
    context: "workspace",
    async onSelect({ rpc, workspace, openPanel }) {
      await rpc(checkpointCreateRpc, { cwd: workspace.directory });
      openPanel("checkpoints");
    },
  });

  client.addCommandCenterItem({
    id: "powerpack-fork-worktree",
    title: "Checkpoints & Fork: Fork Worktree",
    icon: "GitFork",
    keywords: ["fork", "worktree", "branch"],
    context: "workspace",
    async onSelect({ rpc, paseo, workspace, openPanel }) {
      const forked = await rpc(checkpointForkWorktreeRpc, {
        cwd: workspace.directory,
        branchSlug: `fork-${Math.floor(Date.now() / 1000)}`,
      });
      try {
        await paseo.workspaces.open({ cwd: forked.worktreePath });
      } catch {
        openPanel("checkpoints");
      }
    },
  });

  client.addScreen({
    id: "pr-inbox",
    title: "PR Inbox",
    Component: PrInboxScreen,
  });

  client.addSidebarHeaderItem({
    id: "pr-inbox",
    title: "PR Inbox",
    Component: PrInboxSidebarItem,
  });

  client.addCommandCenterItem({
    id: "powerpack-open-pr-inbox",
    title: "Open PR Inbox",
    icon: "GitPullRequest",
    keywords: ["pr", "pull request", "github", "review"],
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: "pr-inbox" });
    },
  });

  client.addScreen({
    id: "workflows",
    title: "Workflows",
    Component: WorkflowsScreen,
  });

  client.addSidebarHeaderItem({
    id: "workflows",
    title: "Workflows",
    Component: WorkflowsSidebarItem,
  });

  client.addWorkspacePanel({
    id: "workflows-panel",
    title: "Workflows",
    icon: "Workflow",
    Component: WorkflowsPanel,
  });

  client.addCommandCenterItem({
    id: "powerpack-open-workflows",
    title: "Open Workflows",
    icon: "Workflow",
    keywords: ["workflow", "dag", "pipeline", "committee"],
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: "workflows" });
    },
  });

  return () => {};
}
