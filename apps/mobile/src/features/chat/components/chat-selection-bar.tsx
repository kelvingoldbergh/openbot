import { SELECTION_ACTION_INSTRUCTIONS, type SelectionAction } from "@openbot/contracts/selection-instruction";
import type { MobileTextKey } from "@openbot/i18n/mobile";
import { Typography } from "heroui-native";
import { useThemeColor } from "heroui-native/hooks";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReducedMotion } from "@/shared/lib/motion";
import { EASE_OUT_CSS } from "@/shared/lib/motion-values";
import { isAndroid } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import {
  ChevronsDownUp,
  CircleQuestionMark,
  Copy,
  FileText,
  type OpenBotIcon,
  Reply,
  Smile,
  Sparkles,
  X,
} from "@/shared/ui/icons";
import { ChatGlassButton } from "./chat-glass-icon-button";

const PRESENCE_MS = 200;
const STAGGER_MS = 24;
const CAPSULE_HEIGHT = isAndroid ? 36 : 40;
const ICON_SIZE = isAndroid ? 14 : 15;
const PILL_CLASS = isAndroid ? "h-9 flex-row items-center px-2.5" : "h-10 flex-row items-center px-3.5";
const PILL_CONTENT_CLASS = isAndroid ? "flex-row items-center gap-1" : "flex-row items-center gap-1.5";
const PILL_TEXT_TYPE = isAndroid ? "body-xs" : "body-sm";

const ACTIONS: readonly { action: SelectionAction; label: MobileTextKey; icon: OpenBotIcon }[] = [
  { action: "Explain", label: "mobile.chat.selection.explain", icon: CircleQuestionMark },
  { action: "Improve", label: "mobile.chat.selection.improve", icon: Sparkles },
  { action: "Shorten", label: "mobile.chat.selection.shorten", icon: ChevronsDownUp },
  { action: "Tone", label: "mobile.chat.selection.tone", icon: Smile },
  { action: "Grammar", label: "mobile.chat.selection.grammar", icon: FileText },
];

function usePresence(visible: boolean) {
  const [mounted, setMounted] = useState(visible);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (visible) {
      setMounted(true);
      const frame = requestAnimationFrame(() => setShown(true));
      return () => cancelAnimationFrame(frame);
    }
    setShown(false);
    const timer = setTimeout(() => setMounted(false), PRESENCE_MS);
    return () => clearTimeout(timer);
  }, [visible]);
  return { mounted, shown };
}

export function ChatSelectionBar({
  visible,
  canSend,
  selectedText = "",
  hasSelection = true,
  liquidGlassAvailable,
  fallbackBackground,
  onAction,
  onQuote,
  onCopy,
  onCancel,
  onInteract,
}: {
  visible: boolean;
  canSend: boolean;
  selectedText?: string;
  hasSelection?: boolean;
  liquidGlassAvailable: boolean;
  fallbackBackground: ViewStyle["backgroundColor"];
  onAction: (instruction: string) => void;
  onQuote?: () => void;
  onCopy?: () => void;
  onCancel?: () => void;
  onInteract?: () => void;
}) {
  const { t } = useText();
  const [foreground, muted, accent] = useThemeColor(["foreground", "muted", "accent"]);
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { mounted, shown } = usePresence(visible);
  if (!mounted) return null;
  const trimmed = selectedText.replace(/\s+/gu, " ").trim();
  const actionReady = canSend && hasSelection;
  const iconColor = String(foreground);

  return (
    <View
      onTouchStart={onInteract}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
      className="gap-1.5 pb-2"
    >
      {isAndroid && (trimmed || onCancel) ? (
        <Animated.View
          style={{
            marginLeft: insets.left + 16,
            marginRight: insets.right + 16,
            transform: [{ translateY: shown || reducedMotion ? 0 : 8 }, { scale: shown || reducedMotion ? 1 : 0.98 }],
            opacity: shown ? 1 : 0,
            transitionProperty: ["transform", "opacity"],
            transitionDuration: PRESENCE_MS,
            transitionTimingFunction: EASE_OUT_CSS,
          }}
        >
          <View
            className="flex-row items-center gap-2.5 rounded-2xl px-3 py-2"
            style={{ backgroundColor: fallbackBackground }}
          >
            <View className="w-1 self-stretch rounded-full" style={{ backgroundColor: String(accent) }} />
            <Typography.Paragraph
              type="body-xs"
              numberOfLines={2}
              className={trimmed ? "min-w-0 flex-1 text-foreground" : "min-w-0 flex-1 text-muted"}
            >
              {trimmed || "Drag handles to pick words"}
            </Typography.Paragraph>
            {onCancel ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("common.cancel")}
                hitSlop={8}
                onPress={onCancel}
                className="size-7 items-center justify-center rounded-full"
                style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
              >
                <X size={16} color={String(muted)} />
              </Pressable>
            ) : null}
          </View>
        </Animated.View>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        accessibilityLabel={t("mobile.chat.selection.label")}
        contentContainerClassName={isAndroid ? "gap-1.5" : "gap-2"}
        contentContainerStyle={{
          paddingLeft: insets.left + (isAndroid ? 12 : 16),
          paddingRight: insets.right + (isAndroid ? 12 : 16),
        }}
      >
        {!isAndroid && onCancel ? (
          <Animated.View
            style={{
              transform: [{ translateY: shown || reducedMotion ? 0 : 8 }, { scale: shown || reducedMotion ? 1 : 0.97 }],
              transitionProperty: "transform",
              transitionDuration: PRESENCE_MS,
              transitionDelay: 0,
              transitionTimingFunction: EASE_OUT_CSS,
            }}
          >
            <ChatGlassButton
              accessibilityLabel={t("common.cancel")}
              className="h-10 flex-row items-center px-3"
              fallbackBackground={fallbackBackground}
              height={CAPSULE_HEIGHT}
              hidden={!shown}
              liquidGlassAvailable={liquidGlassAvailable}
              onPress={onCancel}
            >
              <View className="flex-row items-center gap-1">
                <X size={16} color={String(muted)} />
                <Typography.Paragraph type="body-sm" weight="semibold" className="text-muted">
                  {t("common.cancel")}
                </Typography.Paragraph>
              </View>
            </ChatGlassButton>
          </Animated.View>
        ) : null}

        {onQuote ? (
          <Animated.View
            style={{
              transform: [{ translateY: shown || reducedMotion ? 0 : 8 }, { scale: shown || reducedMotion ? 1 : 0.97 }],
              transitionProperty: "transform",
              transitionDuration: PRESENCE_MS,
              transitionDelay: 0,
              transitionTimingFunction: EASE_OUT_CSS,
            }}
          >
            <ChatGlassButton
              accessibilityLabel="Quote"
              className={PILL_CLASS}
              disabled={!hasSelection}
              fallbackBackground={fallbackBackground}
              height={CAPSULE_HEIGHT}
              hidden={!shown}
              liquidGlassAvailable={liquidGlassAvailable}
              onPress={onQuote}
            >
              <View className={PILL_CONTENT_CLASS}>
                <Reply size={ICON_SIZE} color={iconColor} />
                <Typography.Paragraph type={PILL_TEXT_TYPE} weight="semibold">
                  Quote
                </Typography.Paragraph>
              </View>
            </ChatGlassButton>
          </Animated.View>
        ) : null}

        {onCopy ? (
          <Animated.View
            style={{
              transform: [{ translateY: shown || reducedMotion ? 0 : 8 }, { scale: shown || reducedMotion ? 1 : 0.97 }],
              transitionProperty: "transform",
              transitionDuration: PRESENCE_MS,
              transitionDelay: shown ? STAGGER_MS : 0,
              transitionTimingFunction: EASE_OUT_CSS,
            }}
          >
            <ChatGlassButton
              accessibilityLabel={t(isAndroid ? "common.copy" : "mobile.chat.message.copy")}
              className={PILL_CLASS}
              disabled={!hasSelection}
              fallbackBackground={fallbackBackground}
              height={CAPSULE_HEIGHT}
              hidden={!shown}
              liquidGlassAvailable={liquidGlassAvailable}
              onPress={onCopy}
            >
              <View className={PILL_CONTENT_CLASS}>
                <Copy size={ICON_SIZE} color={iconColor} />
                <Typography.Paragraph type={PILL_TEXT_TYPE} weight="semibold">
                  {t(isAndroid ? "common.copy" : "mobile.chat.message.copy")}
                </Typography.Paragraph>
              </View>
            </ChatGlassButton>
          </Animated.View>
        ) : null}

        {ACTIONS.map(({ action, label, icon: Icon }, index) => (
          <Animated.View
            key={action}
            style={{
              transform: [{ translateY: shown || reducedMotion ? 0 : 8 }, { scale: shown || reducedMotion ? 1 : 0.97 }],
              transitionProperty: "transform",
              transitionDuration: PRESENCE_MS,
              transitionDelay: shown ? (index + 2) * STAGGER_MS : 0,
              transitionTimingFunction: EASE_OUT_CSS,
            }}
          >
            <ChatGlassButton
              accessibilityLabel={t(label)}
              className={PILL_CLASS}
              disabled={!actionReady}
              fallbackBackground={fallbackBackground}
              height={CAPSULE_HEIGHT}
              hidden={!shown}
              liquidGlassAvailable={liquidGlassAvailable}
              onPress={() => onAction(SELECTION_ACTION_INSTRUCTIONS[action])}
            >
              <View className={PILL_CONTENT_CLASS}>
                <Icon size={ICON_SIZE} color={iconColor} />
                <Typography.Paragraph type={PILL_TEXT_TYPE} weight="semibold">
                  {t(label)}
                </Typography.Paragraph>
              </View>
            </ChatGlassButton>
          </Animated.View>
        ))}
      </ScrollView>
    </View>
  );
}
