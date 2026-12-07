import {
  type PluginScreenProps,
  openExternalUrl,
  usePaseo,
  useRpc,
} from "@getpaseo/plugin/client";
import { Icon, Loading, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { type PrItem, prsCheckoutWorktreeRpc, prsListRpc } from "../shared/prs";
import { WORKFLOW_PROVIDERS } from "../shared/workflows";
import { ActionButton, StatusBadge, formatIsoDate } from "./ui-helpers";

function decisionTone(decision: string | null) {
  switch (decision) {
    case "APPROVED":
      return "success" as const;
    case "CHANGES_REQUESTED":
      return "danger" as const;
    case "REVIEW_REQUIRED":
      return "warning" as const;
    default:
      return "muted" as const;
  }
}

export function PrInboxScreen({ theme, layout, navigation }: PluginScreenProps) {
  const paseo = usePaseo();
  const toast = useToast();
  const listPrs = useRpc(prsListRpc);
  const checkoutWorktree = useRpc(prsCheckoutWorktreeRpc);

  const [filterText, setFilterText] = useState("");
  const [reviewProvider, setReviewProvider] = useState("claude");

  const prsQuery = useQuery({
    queryKey: ["powerpack", "prs"],
    queryFn: () => listPrs({}),
  });

  const checkoutMutation = useMutation({
    mutationFn: async (input: { pr: PrItem; launchReviewAgent: boolean }) => {
      const result = await checkoutWorktree({
        repoPath: input.pr.repoPath,
        prNumber: input.pr.number,
        launchReviewAgent: input.launchReviewAgent,
        provider: reviewProvider,
      });

      let openedWorkspaceId: string | null = null;
      try {
        const ws = await paseo.workspaces.open({ cwd: result.worktreePath });
        openedWorkspaceId = ws.id;
      } catch {
        // worktree still checked out on daemon even if workspace open fails
      }

      return { result, openedWorkspaceId };
    },
    onSuccess: ({ result, openedWorkspaceId }) => {
      toast.show(result.message, { variant: "success" });
      if (result.agentId && navigation) {
        navigation.openAgent({ agentId: result.agentId });
      } else if (openedWorkspaceId && navigation) {
        navigation.openWorkspace({ workspaceId: openedWorkspaceId });
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to checkout PR worktree");
    },
  });

  const filteredPrs = useMemo(() => {
    const all = prsQuery.data?.prs ?? [];
    const q = filterText.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (pr) =>
        pr.title.toLowerCase().includes(q) ||
        pr.repoName.toLowerCase().includes(q) ||
        pr.headRefName.toLowerCase().includes(q) ||
        pr.authorLogin.toLowerCase().includes(q) ||
        String(pr.number).includes(q),
    );
  }, [prsQuery.data?.prs, filterText]);

  const pad = layout.compact ? 16 : 24;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: pad, gap: 16 }}
    >
      <View
        style={{
          flexDirection: layout.compact ? "column" : "row",
          alignItems: layout.compact ? "flex-start" : "center",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Icon name="GitPullRequest" size={20} color={theme.colors.foreground} />
            <Text style={{ color: theme.colors.foreground, fontSize: 20, fontWeight: "700" }}>
              PR Inbox
            </Text>
          </View>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>
            Scanned {prsQuery.data?.scannedRepos.length ?? 0} repositories under project roots
          </Text>
        </View>
        <ActionButton
          label={prsQuery.isFetching ? "Scanning..." : "Refresh PRs"}
          icon="RefreshCw"
          variant="primary"
          theme={theme}
          disabled={prsQuery.isFetching}
          onPress={() => void prsQuery.refetch()}
        />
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
        <TextInput
          value={filterText}
          onChangeText={setFilterText}
          placeholder="Filter by repository, PR number, title, branch, or author..."
          placeholderTextColor={theme.colors.foregroundMuted}
          style={{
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
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            Review Agent Provider:
          </Text>
          {WORKFLOW_PROVIDERS.map((provider) => (
            <ActionButton
              key={provider}
              label={provider}
              theme={theme}
              variant={reviewProvider === provider ? "primary" : "secondary"}
              onPress={() => setReviewProvider(provider)}
            />
          ))}
        </View>
      </View>

      {(prsQuery.data?.warnings.length ?? 0) > 0 ? (
        <View
          style={{
            padding: 12,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: theme.colors.statusWarning,
            backgroundColor: theme.colors.surface1,
            gap: 4,
          }}
        >
          <Text style={{ color: theme.colors.statusWarning, fontSize: 13, fontWeight: "600" }}>
            Scanner Notices
          </Text>
          {prsQuery.data?.warnings.map((warning, idx) => (
            <Text key={idx} style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
              {warning}
            </Text>
          ))}
        </View>
      ) : null}

      {prsQuery.isLoading ? (
        <View style={{ height: 140 }}>
          <Loading />
        </View>
      ) : prsQuery.isError ? (
        <View
          style={{
            padding: 14,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: theme.colors.statusDanger,
            backgroundColor: theme.colors.surface1,
          }}
        >
          <Text style={{ color: theme.colors.statusDanger, fontSize: 13 }}>
            {prsQuery.error instanceof Error ? prsQuery.error.message : "Failed to load PR inbox"}
          </Text>
        </View>
      ) : filteredPrs.length === 0 ? (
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
            No open pull requests matched.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {filteredPrs.map((pr) => (
            <View
              key={`${pr.repoPath}#${pr.number}`}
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
                  <StatusBadge label={pr.repoName} tone="info" theme={theme} />
                  <Text style={{ color: theme.colors.foreground, fontSize: 15, fontWeight: "700" }}>
                    #{pr.number} {pr.title}
                  </Text>
                </View>
                {pr.reviewDecision ? (
                  <StatusBadge
                    label={pr.reviewDecision}
                    tone={decisionTone(pr.reviewDecision)}
                    theme={theme}
                  />
                ) : null}
              </View>

              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                branch: {pr.headRefName || "unknown"} | author: @{pr.authorLogin} | updated:{" "}
                {formatIsoDate(pr.updatedAt)}
              </Text>

              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <ActionButton
                  label="Worktree Checkout"
                  icon="GitBranch"
                  theme={theme}
                  disabled={checkoutMutation.isPending}
                  onPress={() => checkoutMutation.mutate({ pr, launchReviewAgent: false })}
                />
                <ActionButton
                  label={`Worktree + ${reviewProvider} Review`}
                  icon="Play"
                  variant="primary"
                  theme={theme}
                  disabled={checkoutMutation.isPending}
                  onPress={() => checkoutMutation.mutate({ pr, launchReviewAgent: true })}
                />
                {pr.url ? (
                  <ActionButton
                    label="Open on GitHub"
                    icon="ExternalLink"
                    theme={theme}
                    onPress={() => {
                      void openExternalUrl(pr.url).catch((err) => {
                        toast.error(err instanceof Error ? err.message : "Failed to open URL");
                      });
                    }}
                  />
                ) : null}
              </View>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}
