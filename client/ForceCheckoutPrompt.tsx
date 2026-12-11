import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import type { PrItem } from "../shared/prs";
import { ActionButton } from "./ui-helpers";

export interface PendingForceCheckout {
  pr: PrItem;
  launchReviewAgent: boolean;
  worktreePath: string;
  branch: string | null;
  checkoutError: string;
}

export function ForceCheckoutPrompt({
  pending,
  theme,
  isSubmitting,
  onConfirm,
  onCancel,
}: {
  pending: PendingForceCheckout;
  theme: PluginTheme;
  isSubmitting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <View
      style={{
        padding: 14,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.colors.statusDanger,
        backgroundColor: theme.colors.surface1,
        gap: 10,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="AlertTriangle" size={18} color={theme.colors.statusDanger} />
        <Text style={{ color: theme.colors.statusDanger, fontSize: 14, fontWeight: "700" }}>
          Confirm branch reset before force checkout
        </Text>
      </View>

      <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>
        Ordinary checkout failed for PR #{pending.pr.number} ({pending.pr.title}). Resetting the
        branch with --force can discard local commits in the target worktree.
      </Text>

      <View
        style={{
          padding: 10,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface0,
          gap: 4,
        }}
      >
        <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "600" }}>
          Target worktree: {pending.worktreePath}
        </Text>
        {pending.branch ? (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            Current branch: {pending.branch}
          </Text>
        ) : null}
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          Details: {pending.checkoutError}
        </Text>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <ActionButton
          label="Cancel"
          theme={theme}
          disabled={isSubmitting}
          onPress={onCancel}
        />
        <ActionButton
          label={isSubmitting ? "Resetting..." : "Reset Branch in Worktree"}
          icon="RotateCcw"
          variant="danger"
          theme={theme}
          disabled={isSubmitting}
          onPress={onConfirm}
        />
      </View>
    </View>
  );
}
