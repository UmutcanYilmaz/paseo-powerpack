import type { PluginTheme } from "@getpaseo/plugin";
import { openExternalUrl } from "@getpaseo/plugin/client";
import { Text, View } from "react-native";
import type { PrItem } from "../shared/prs";
import { ActionButton, type BadgeTone, StatusBadge, formatIsoDate } from "./ui-helpers";

function decisionTone(decision: string | null): BadgeTone {
  switch (decision) {
    case "APPROVED":
      return "success";
    case "CHANGES_REQUESTED":
      return "danger";
    case "REVIEW_REQUIRED":
      return "warning";
    default:
      return "muted";
  }
}

export function PrItemCard({
  pr,
  theme,
  reviewProvider,
  isPending,
  onCheckout,
  onOpenError,
}: {
  pr: PrItem;
  theme: PluginTheme;
  reviewProvider: string;
  isPending: boolean;
  onCheckout: (launchReviewAgent: boolean) => void;
  onOpenError: (message: string) => void;
}) {
  return (
    <View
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
          disabled={isPending}
          onPress={() => onCheckout(false)}
        />
        <ActionButton
          label={`Worktree + ${reviewProvider} Review`}
          icon="Play"
          variant="primary"
          theme={theme}
          disabled={isPending}
          onPress={() => onCheckout(true)}
        />
        {pr.url ? (
          <ActionButton
            label="Open on GitHub"
            icon="ExternalLink"
            theme={theme}
            onPress={() => {
              void openExternalUrl(pr.url).catch((err) => {
                onOpenError(err instanceof Error ? err.message : "Failed to open URL");
              });
            }}
          />
        ) : null}
      </View>
    </View>
  );
}
