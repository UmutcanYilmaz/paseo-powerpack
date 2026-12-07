import {
  type PluginWorkspacePanelProps,
  usePaseo,
  useRpc,
  useWorkspace,
} from "@getpaseo/plugin/client";
import { Icon, Loading, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import {
  type CheckpointEntry,
  checkpointCreateRpc,
  checkpointForkWorktreeRpc,
  checkpointListRpc,
  checkpointRewindRpc,
} from "../shared/checkpoints";
import { ActionButton, StatusBadge, formatTimestamp } from "./ui-helpers";

export function CheckpointsPanel({
  theme,
  layout,
  workspaceId,
  navigation,
}: PluginWorkspacePanelProps) {
  const workspace = useWorkspace(workspaceId, (item) => ({
    id: item.id,
    name: item.name,
    directory: item.directory,
    branch: item.branch,
  }));
  const cwd = workspace?.directory ?? "";

  const paseo = usePaseo();
  const toast = useToast();
  const queryClient = useQueryClient();

  const listCheckpoints = useRpc(checkpointListRpc);
  const createCheckpoint = useRpc(checkpointCreateRpc);
  const rewindCheckpoint = useRpc(checkpointRewindRpc);
  const forkWorktree = useRpc(checkpointForkWorktreeRpc);

  const [labelInput, setLabelInput] = useState("");
  const [slugInput, setSlugInput] = useState("");
  const [openInPaseo, setOpenInPaseo] = useState(true);
  const [launchAgentOnFork, setLaunchAgentOnFork] = useState(false);

  const queryKey = useMemo(() => ["powerpack", "checkpoints", cwd], [cwd]);

  const listQuery = useQuery({
    queryKey,
    enabled: Boolean(cwd),
    queryFn: () => listCheckpoints({ cwd }),
  });

  const createMutation = useMutation({
    mutationFn: (label?: string) => createCheckpoint({ cwd, label }),
    onSuccess: async (entry) => {
      setLabelInput("");
      toast.show(`Checkpoint saved: ${entry.label}`, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to create checkpoint");
    },
  });

  const rewindMutation = useMutation({
    mutationFn: (ref: string) => rewindCheckpoint({ cwd, ref }),
    onSuccess: async (res) => {
      toast.show(`Rewound to ${res.restoredRef} (backup: ${res.backupRef})`, {
        variant: "success",
      });
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to rewind checkpoint");
    },
  });

  const forkMutation = useMutation({
    mutationFn: async (input: { ref?: string; branchSlug: string }) => {
      const forked = await forkWorktree({ cwd, ref: input.ref, branchSlug: input.branchSlug });
      let openedWorkspaceId: string | null = null;
      if (openInPaseo) {
        const ws = await paseo.workspaces.open({ cwd: forked.worktreePath });
        openedWorkspaceId = ws.id;
        if (launchAgentOnFork) {
          await ws.agents.create({
            config: { provider: "claude" },
            title: `Fork: ${forked.branch}`,
          });
        }
      }
      return { forked, openedWorkspaceId };
    },
    onSuccess: ({ forked, openedWorkspaceId }) => {
      setSlugInput("");
      toast.show(`Forked ${forked.branch} at ${forked.worktreePath}`, {
        variant: "success",
      });
      if (openedWorkspaceId && navigation) {
        navigation.openWorkspace({ workspaceId: openedWorkspaceId });
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to fork worktree");
    },
  });

  const pad = layout.compact ? 14 : 20;

  if (!workspace) {
    return (
      <View style={{ flex: 1, padding: pad, backgroundColor: theme.colors.surface0 }}>
        <Text style={{ color: theme.colors.foregroundMuted }}>Workspace unavailable.</Text>
      </View>
    );
  }

  const handleFork = (ref?: string) => {
    const defaultSlug = `cp-${Math.floor(Date.now() / 1000)}`;
    const branchSlug = slugInput.trim() || defaultSlug;
    forkMutation.mutate({ ref, branchSlug });
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: pad, gap: 16 }}
    >
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Icon name="GitBranch" size={18} color={theme.colors.foreground} />
            <Text style={{ color: theme.colors.foreground, fontSize: 18, fontWeight: "700" }}>
              Checkpoints & Fork
            </Text>
          </View>
          <ActionButton
            label="Refresh"
            icon="RefreshCw"
            theme={theme}
            disabled={listQuery.isFetching}
            onPress={() => void listQuery.refetch()}
          />
        </View>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          {listQuery.data?.repoRoot ?? cwd}
          {listQuery.data?.headBranch ? ` (${listQuery.data.headBranch})` : ""}
        </Text>
      </View>

      <View
        style={{
          padding: 14,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          gap: 10,
        }}
      >
        <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "600" }}>
          Create Non-Destructive Snapshot
        </Text>
        <View style={{ flexDirection: layout.compact ? "column" : "row", gap: 8 }}>
          <TextInput
            value={labelInput}
            onChangeText={setLabelInput}
            placeholder="Optional label (e.g. before-refactor)"
            placeholderTextColor={theme.colors.foregroundMuted}
            style={{
              flex: 1,
              minHeight: 38,
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface0,
              color: theme.colors.foreground,
              fontSize: 13,
            }}
          />
          <ActionButton
            label={createMutation.isPending ? "Saving..." : "Create Checkpoint"}
            icon="Plus"
            variant="primary"
            theme={theme}
            disabled={createMutation.isPending}
            onPress={() => createMutation.mutate(labelInput.trim() || undefined)}
          />
        </View>
      </View>

      <View
        style={{
          padding: 14,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          gap: 10,
        }}
      >
        <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "600" }}>
          Fork Sibling Worktree
        </Text>
        <View style={{ flexDirection: layout.compact ? "column" : "row", gap: 8 }}>
          <TextInput
            value={slugInput}
            onChangeText={setSlugInput}
            placeholder="Branch slug (e.g. experiment-auth)"
            placeholderTextColor={theme.colors.foregroundMuted}
            style={{
              flex: 1,
              minHeight: 38,
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface0,
              color: theme.colors.foreground,
              fontSize: 13,
            }}
          />
          <ActionButton
            label={forkMutation.isPending ? "Forking..." : "Fork from HEAD"}
            icon="GitFork"
            theme={theme}
            disabled={forkMutation.isPending}
            onPress={() => handleFork(undefined)}
          />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <ActionButton
            label={openInPaseo ? "Open in Paseo: ON" : "Open in Paseo: OFF"}
            theme={theme}
            onPress={() => setOpenInPaseo((prev) => !prev)}
          />
          {openInPaseo ? (
            <ActionButton
              label={launchAgentOnFork ? "Auto-start Claude: ON" : "Auto-start Claude: OFF"}
              theme={theme}
              onPress={() => setLaunchAgentOnFork((prev) => !prev)}
            />
          ) : null}
        </View>
      </View>

      {listQuery.isLoading ? (
        <View style={{ height: 120 }}>
          <Loading />
        </View>
      ) : listQuery.data?.error ? (
        <View
          style={{
            padding: 14,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: theme.colors.statusWarning,
            backgroundColor: theme.colors.surface1,
          }}
        >
          <Text style={{ color: theme.colors.statusWarning, fontSize: 13 }}>
            {listQuery.data.error}
          </Text>
        </View>
      ) : (listQuery.data?.checkpoints.length ?? 0) === 0 ? (
        <View
          style={{
            padding: 16,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface1,
          }}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>
            No checkpoints recorded yet. Create a snapshot above or run /checkpoint in the composer.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {listQuery.data?.checkpoints.map((cp: CheckpointEntry) => (
            <View
              key={cp.ref}
              style={{
                padding: 14,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
                gap: 8,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "600" }}>
                    {cp.label}
                  </Text>
                  <StatusBadge label={cp.sha.slice(0, 8)} tone="info" theme={theme} />
                </View>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                  {formatTimestamp(cp.timestamp)}
                </Text>
              </View>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                {cp.ref}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <ActionButton
                  label={rewindMutation.isPending ? "Rewinding..." : "Rewind"}
                  icon="RotateCcw"
                  theme={theme}
                  disabled={rewindMutation.isPending}
                  onPress={() => rewindMutation.mutate(cp.ref)}
                />
                <ActionButton
                  label="Fork Worktree"
                  icon="GitFork"
                  theme={theme}
                  disabled={forkMutation.isPending}
                  onPress={() => handleFork(cp.ref)}
                />
              </View>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}
