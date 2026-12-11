import { type PluginScreenProps, usePaseo, useRpc } from "@getpaseo/plugin/client";
import { Icon, Loading, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { type PrItem, prsCheckoutWorktreeRpc, prsListRpc } from "../shared/prs";
import { WORKFLOW_PROVIDERS } from "../shared/workflows";
import { ForceCheckoutPrompt, type PendingForceCheckout } from "./ForceCheckoutPrompt";
import { PrItemCard } from "./PrItemCard";
import { ActionButton } from "./ui-helpers";

export function PrInboxScreen({ theme, layout, navigation }: PluginScreenProps) {
  const paseo = usePaseo();
  const toast = useToast();
  const listPrs = useRpc(prsListRpc);
  const checkoutWorktree = useRpc(prsCheckoutWorktreeRpc);

  const [filterText, setFilterText] = useState("");
  const [reviewProvider, setReviewProvider] = useState("claude");
  const [pendingForce, setPendingForce] = useState<PendingForceCheckout | null>(null);

  const prsQuery = useQuery({
    queryKey: ["powerpack", "prs"],
    queryFn: () => listPrs({}),
  });

  const checkoutMutation = useMutation({
    mutationFn: async (input: {
      pr: PrItem;
      launchReviewAgent: boolean;
      forceResetBranch?: boolean;
    }) => {
      const result = await checkoutWorktree({
        repoPath: input.pr.repoPath,
        prNumber: input.pr.number,
        launchReviewAgent: input.launchReviewAgent,
        provider: reviewProvider,
        forceResetBranch: input.forceResetBranch,
      });

      if (result.requiresForceConfirmation) {
        return { input, result, openedWorkspaceId: null };
      }

      let openedWorkspaceId: string | null = null;
      try {
        const ws = await paseo.workspaces.open({ cwd: result.worktreePath });
        openedWorkspaceId = ws.id;
      } catch {
        // worktree still checked out on daemon even if workspace open fails
      }

      return { input, result, openedWorkspaceId };
    },
    onSuccess: ({ input, result, openedWorkspaceId }) => {
      if (result.requiresForceConfirmation) {
        setPendingForce({
          pr: input.pr,
          launchReviewAgent: input.launchReviewAgent,
          worktreePath: result.worktreePath,
          branch: result.branch,
          checkoutError: result.message,
        });
        toast.show("Checkout stopped: confirm before resetting worktree branch.", {
          variant: "warning",
        });
        return;
      }

      setPendingForce(null);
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

      {pendingForce ? (
        <ForceCheckoutPrompt
          pending={pendingForce}
          theme={theme}
          isSubmitting={checkoutMutation.isPending}
          onCancel={() => setPendingForce(null)}
          onConfirm={() =>
            checkoutMutation.mutate({
              pr: pendingForce.pr,
              launchReviewAgent: pendingForce.launchReviewAgent,
              forceResetBranch: true,
            })
          }
        />
      ) : null}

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
            <PrItemCard
              key={`${pr.repoPath}#${pr.number}`}
              pr={pr}
              theme={theme}
              reviewProvider={reviewProvider}
              isPending={checkoutMutation.isPending}
              onCheckout={(launchReviewAgent) =>
                checkoutMutation.mutate({ pr, launchReviewAgent })
              }
              onOpenError={(msg) => toast.error(msg)}
            />
          ))}
        </View>
      )}
    </ScrollView>
  );
}
