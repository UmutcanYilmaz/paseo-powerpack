import {
  type PluginHostNavigationActions,
  type PluginScreenProps,
  type PluginWorkspacePanelProps,
  useRpc,
  useWorkspace,
} from "@getpaseo/plugin/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, Loading, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import {
  WORKFLOW_PRESETS,
  WORKFLOW_PROVIDERS,
  type WorkflowProvider,
  type WorkflowRun,
  type WorkflowStageSpec,
  type WorkflowStageStatus,
  workflowsCancelRunRpc,
  workflowsListRunsRpc,
  workflowsStartRunRpc,
} from "../shared/workflows";
import { ActionButton, type BadgeTone, StatusBadge, formatIsoDate } from "./ui-helpers";

function statusTone(status: WorkflowStageStatus): BadgeTone {
  switch (status) {
    case "completed":
      return "success";
    case "running":
      return "info";
    case "failed":
      return "danger";
    case "queued":
    default:
      return "muted";
  }
}

function defaultCustomStages(): WorkflowStageSpec[] {
  return [
    {
      id: "stage-1",
      title: "Plan & Implement",
      provider: "claude",
      prompt: "Analyze the goal and implement the required changes cleanly.",
      dependsOn: [],
    },
    {
      id: "stage-2",
      title: "Verify & Review",
      provider: "antigravity",
      prompt: "Verify the implementation, run checks, and summarize findings.",
      dependsOn: ["stage-1"],
    },
  ];
}

function WorkflowsView({
  theme,
  compact,
  initialCwd,
  navigation,
}: {
  theme: PluginTheme;
  compact: boolean;
  initialCwd?: string;
  navigation?: PluginHostNavigationActions;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const listRuns = useRpc(workflowsListRunsRpc);
  const startRun = useRpc(workflowsStartRunRpc);
  const cancelRun = useRpc(workflowsCancelRunRpc);

  const [selectedPreset, setSelectedPreset] = useState(() => WORKFLOW_PRESETS[0].id);
  const [goal, setGoal] = useState("");
  const [cwd, setCwd] = useState(initialCwd || "~/Projects");
  const [customStages, setCustomStages] = useState<WorkflowStageSpec[]>(defaultCustomStages);

  useEffect(() => {
    if (initialCwd) {
      setCwd(initialCwd);
    }
  }, [initialCwd]);

  const queryKey = ["powerpack", "workflows"];
  const runsQuery = useQuery({
    queryKey,
    queryFn: () => listRuns({}),
    refetchInterval: (query) => {
      const runs = query.state.data?.runs ?? [];
      return runs.some((r) => r.status === "running" || r.status === "queued") ? 3000 : false;
    },
  });

  const startMutation = useMutation({
    mutationFn: () =>
      startRun({
        presetId: selectedPreset,
        title:
          selectedPreset === "custom"
            ? "Custom Pipeline"
            : WORKFLOW_PRESETS.find((p) => p.id === selectedPreset)?.title,
        goal: goal.trim(),
        cwd: cwd.trim(),
        stages: selectedPreset === "custom" ? customStages : undefined,
      }),
    onSuccess: async ({ run }) => {
      setGoal("");
      toast.show(`Started workflow: ${run.title}`, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to start workflow");
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (runId: string) => cancelRun({ runId }),
    onSuccess: async () => {
      toast.show("Workflow cancelled", { variant: "warning" });
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to cancel workflow");
    },
  });

  const pad = compact ? 14 : 22;

  const updateCustomStage = (idx: number, patch: Partial<WorkflowStageSpec>) => {
    setCustomStages((prev) =>
      prev.map((stage, i) => (i === idx ? { ...stage, ...patch } : stage)),
    );
  };

  const addCustomStage = () => {
    setCustomStages((prev) => {
      const nextNum = prev.length + 1;
      const prevStage = prev[prev.length - 1];
      return [
        ...prev,
        {
          id: `stage-${nextNum}`,
          title: `Stage ${nextNum}`,
          provider: "claude",
          prompt: "Continue the workflow based on upstream results.",
          dependsOn: prevStage ? [prevStage.id] : [],
        },
      ];
    });
  };

  const removeCustomStage = (idx: number) => {
    setCustomStages((prev) => {
      if (prev.length <= 1) return prev;
      const removedId = prev[idx]?.id;
      return prev
        .filter((_, i) => i !== idx)
        .map((stage) => ({
          ...stage,
          dependsOn: stage.dependsOn.filter((dep) => dep !== removedId),
        }));
    });
  };

  const inputStyle = {
    minHeight: 38,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface0,
    color: theme.colors.foreground,
    fontSize: 13,
  } as const;

  const activePreset = WORKFLOW_PRESETS.find((item) => item.id === selectedPreset);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: pad, gap: 16 }}
    >
      <View
        style={{
          flexDirection: compact ? "column" : "row",
          alignItems: compact ? "flex-start" : "center",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="Workflow" size={20} color={theme.colors.foreground} />
          <Text style={{ color: theme.colors.foreground, fontSize: 20, fontWeight: "700" }}>
            Multi-Stage Workflows
          </Text>
        </View>
        <ActionButton
          label={runsQuery.isFetching ? "Refreshing..." : "Refresh Runs"}
          icon="RefreshCw"
          theme={theme}
          disabled={runsQuery.isFetching}
          onPress={() => void runsQuery.refetch()}
        />
      </View>

      <View
        style={{
          padding: 14,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          gap: 12,
        }}
      >
        <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "600" }}>
          Launch Pipeline
        </Text>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {WORKFLOW_PRESETS.map((preset) => (
            <ActionButton
              key={preset.id}
              label={preset.title}
              theme={theme}
              variant={selectedPreset === preset.id ? "primary" : "secondary"}
              onPress={() => setSelectedPreset(preset.id)}
            />
          ))}
          <ActionButton
            label="Custom DAG"
            theme={theme}
            variant={selectedPreset === "custom" ? "primary" : "secondary"}
            onPress={() => setSelectedPreset("custom")}
          />
        </View>

        {activePreset ? (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            {activePreset.description}
          </Text>
        ) : null}

        <TextInput
          value={cwd}
          onChangeText={setCwd}
          placeholder="Target working directory (cwd)"
          placeholderTextColor={theme.colors.foregroundMuted}
          style={inputStyle}
        />

        <TextInput
          value={goal}
          onChangeText={setGoal}
          multiline
          placeholder="Describe the workflow goal..."
          placeholderTextColor={theme.colors.foregroundMuted}
          style={{ ...inputStyle, minHeight: 72, textAlignVertical: "top" }}
        />

        {selectedPreset === "custom" ? (
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
                Custom Stages
              </Text>
              <ActionButton label="Add Stage" icon="Plus" theme={theme} onPress={addCustomStage} />
            </View>
            {customStages.map((stage, idx) => (
              <View
                key={stage.id}
                style={{
                  padding: 12,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface0,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>
                    {stage.id}
                  </Text>
                  {customStages.length > 1 ? (
                    <ActionButton
                      label="Remove"
                      icon="Trash2"
                      theme={theme}
                      onPress={() => removeCustomStage(idx)}
                    />
                  ) : null}
                </View>
                <TextInput
                  value={stage.title}
                  onChangeText={(value) => updateCustomStage(idx, { title: value })}
                  placeholder="Stage title"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  style={inputStyle}
                />
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {WORKFLOW_PROVIDERS.map((provider: WorkflowProvider) => (
                    <ActionButton
                      key={provider}
                      label={provider}
                      theme={theme}
                      variant={stage.provider === provider ? "primary" : "secondary"}
                      onPress={() => updateCustomStage(idx, { provider })}
                    />
                  ))}
                </View>
                <TextInput
                  value={stage.prompt}
                  onChangeText={(value) => updateCustomStage(idx, { prompt: value })}
                  multiline
                  placeholder="Stage instructions"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  style={{ ...inputStyle, minHeight: 54 }}
                />
                <TextInput
                  value={stage.dependsOn.join(", ")}
                  onChangeText={(value) =>
                    updateCustomStage(idx, {
                      dependsOn: value
                        .split(",")
                        .map((item) => item.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder="Depends on stage IDs (comma-separated, e.g. stage-1)"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  style={inputStyle}
                />
              </View>
            ))}
          </View>
        ) : null}

        <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
          <ActionButton
            label={startMutation.isPending ? "Starting..." : "Start Workflow"}
            icon="Play"
            variant="primary"
            theme={theme}
            disabled={startMutation.isPending || !goal.trim() || !cwd.trim()}
            onPress={() => startMutation.mutate()}
          />
        </View>
      </View>

      {runsQuery.isLoading ? (
        <View style={{ height: 120 }}>
          <Loading />
        </View>
      ) : (runsQuery.data?.runs.length ?? 0) === 0 ? (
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
            No workflow runs yet. Select a preset or build a custom DAG above to start.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          {runsQuery.data?.runs.map((run: WorkflowRun) => (
            <View
              key={run.id}
              style={{
                padding: 14,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
                gap: 10,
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
                  <StatusBadge label={run.status.toUpperCase()} tone={statusTone(run.status)} theme={theme} />
                  <Text style={{ color: theme.colors.foreground, fontSize: 15, fontWeight: "700" }}>
                    {run.title}
                  </Text>
                </View>
                {run.status === "running" || run.status === "queued" ? (
                  <ActionButton
                    label="Cancel"
                    icon="Square"
                    variant="danger"
                    theme={theme}
                    disabled={cancelMutation.isPending}
                    onPress={() => cancelMutation.mutate(run.id)}
                  />
                ) : null}
              </View>

              <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>{run.goal}</Text>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                cwd: {run.cwd} | started: {formatIsoDate(run.createdAt)}
              </Text>

              <View style={{ gap: 8 }}>
                {run.stages.map((stage) => (
                  <View
                    key={stage.id}
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.surface0,
                      gap: 6,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: 6,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <StatusBadge
                          label={stage.status}
                          tone={statusTone(stage.status)}
                          theme={theme}
                        />
                        <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
                          {stage.title}
                        </Text>
                        <StatusBadge label={stage.provider} tone="muted" theme={theme} />
                      </View>
                      {stage.agentId && navigation ? (
                        <ActionButton
                          label="Open Agent"
                          icon="Terminal"
                          theme={theme}
                          onPress={() => navigation.openAgent({ agentId: stage.agentId! })}
                        />
                      ) : null}
                    </View>
                    {stage.dependsOn.length > 0 ? (
                      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                        depends on: {stage.dependsOn.join(", ")}
                      </Text>
                    ) : null}
                    {stage.error ? (
                      <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>
                        {stage.error}
                      </Text>
                    ) : null}
                    {stage.output ? (
                      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                        {stage.output.slice(0, 600)}
                        {stage.output.length > 600 ? "..." : ""}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

export function WorkflowsScreen({ theme, layout, navigation }: PluginScreenProps) {
  return (
    <WorkflowsView
      theme={theme}
      compact={layout.compact}
      navigation={navigation}
    />
  );
}

export function WorkflowsPanel({
  theme,
  layout,
  workspaceId,
  navigation,
}: PluginWorkspacePanelProps) {
  const directory = useWorkspace(workspaceId, (workspace) => workspace.directory);
  return (
    <WorkflowsView
      theme={theme}
      compact={layout.compact}
      initialCwd={directory ?? undefined}
      navigation={navigation}
    />
  );
}
