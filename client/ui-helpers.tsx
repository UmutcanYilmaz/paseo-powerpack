import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";

export type BadgeTone = "muted" | "success" | "warning" | "danger" | "info";

export function toneColor(theme: PluginTheme, tone: BadgeTone): string {
  switch (tone) {
    case "success":
      return theme.colors.statusSuccess;
    case "warning":
      return theme.colors.statusWarning;
    case "danger":
      return theme.colors.statusDanger;
    case "info":
      return theme.colors.accent;
    case "muted":
    default:
      return theme.colors.foregroundMuted;
  }
}

export function StatusBadge({
  label,
  tone = "muted",
  theme,
}: {
  label: string;
  tone?: BadgeTone;
  theme: PluginTheme;
}) {
  const color = toneColor(theme, tone);
  return (
    <View
      style={{
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: color,
        backgroundColor: theme.colors.surface2,
      }}
    >
      <Text style={{ color, fontSize: 11, fontWeight: "600" }}>{label}</Text>
    </View>
  );
}

export function ActionButton({
  label,
  onPress,
  theme,
  variant = "secondary",
  disabled = false,
  icon,
}: {
  label: string;
  onPress: () => void;
  theme: PluginTheme;
  variant?: "primary" | "secondary" | "danger";
  disabled?: boolean;
  icon?: string;
}) {
  const backgroundColor =
    variant === "primary"
      ? theme.colors.accent
      : variant === "danger"
        ? theme.colors.statusDanger
        : theme.colors.surface2;
  const textColor =
    variant === "primary" || variant === "danger"
      ? theme.colors.accentForeground
      : theme.colors.foreground;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 8,
        borderWidth: variant === "secondary" ? 1 : 0,
        borderColor: theme.colors.border,
        backgroundColor,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {icon ? <Icon name={icon} size={14} color={textColor} /> : null}
      <Text style={{ color: textColor, fontSize: 13, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

export function formatTimestamp(epochSeconds: number): string {
  if (!epochSeconds) return "unknown time";
  try {
    return new Date(epochSeconds * 1000).toLocaleString();
  } catch {
    return String(epochSeconds);
  }
}

export function formatIsoDate(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}
