import { useThemeColor } from "heroui-native/hooks";
import { useId } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useCSSVariable } from "uniwind";

import { ProgressiveSheetBlur } from "@/shared/components/progressive-sheet-blur";
import { isIOS } from "@/shared/lib/platform";

const FADE_STOPS = [
  { offset: 0, opacity: 1 },
  { offset: 0.24, opacity: 0.85 },
  { offset: 0.5, opacity: 0.5 },
  { offset: 0.72, opacity: 0.19 },
  { offset: 0.9, opacity: 0.028 },
  { offset: 1, opacity: 0 },
];
const BAR_COVER_OPACITY = 0.88;
const BAR_FADE_STEPS = 6;

interface AndroidBarCover {
  color?: string;
  height: number;
  statusBarHeight: number;
  barBottom: number;
}

function barCoverStops({ height, statusBarHeight, barBottom }: AndroidBarCover) {
  const fadeFrom = barBottom / height;
  const fade = Array.from({ length: BAR_FADE_STEPS + 1 }, (_, index) => {
    const progress = index / BAR_FADE_STEPS;
    return {
      offset: fadeFrom + progress * (1 - fadeFrom),
      opacity: (index === 0 ? 1 : BAR_COVER_OPACITY) * (1 - progress * progress * (3 - 2 * progress)),
    };
  });
  const solid = statusBarHeight > 0 ? [{ offset: 0, opacity: 1 }] : [];
  return [...solid, { offset: statusBarHeight / height, opacity: 1 }, { offset: fadeFrom, opacity: 1 }, ...fade.slice(1)];
}

interface SheetScrollEdgeEffectProps {
  style: StyleProp<ViewStyle>;
  surface?: "canvas" | "sheet";
  fadeStart?: number;
  androidBarCover?: AndroidBarCover;
  androidBottomColor?: string;
}

function AndroidScrollEdgeEffect({
  style,
  surface,
  androidBarCover,
  androidBottomColor,
}: {
  style: StyleProp<ViewStyle>;
  surface: "canvas" | "sheet";
  androidBarCover?: AndroidBarCover;
  androidBottomColor?: string;
}) {
  const background = useThemeColor("background");
  const sheet = useCSSVariable("--openbot-bg-sheet");
  const gradientId = `sheet-scroll-edge-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const color =
    androidBottomColor ??
    androidBarCover?.color ??
    String(surface === "sheet" ? (sheet ?? background) : background);
  const stops = androidBarCover ? barCoverStops(androidBarCover) : FADE_STOPS;
  return (
    <View pointerEvents="none" style={style}>
      <Svg height="100%" width="100%">
        <Defs>
          <LinearGradient
            id={gradientId}
            x1="0"
            x2="0"
            y1={androidBottomColor ? "1" : "0"}
            y2={androidBottomColor ? "0" : "1"}
          >
            {stops.map(({ offset, opacity }) => (
              <Stop key={`${offset}-${opacity}`} offset={offset} stopColor={color} stopOpacity={opacity} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect fill={`url(#${gradientId})`} height="100%" width="100%" />
      </Svg>
    </View>
  );
}

export function SheetScrollEdgeEffect({
  style,
  surface = "canvas",
  fadeStart = 0,
  androidBarCover,
  androidBottomColor,
}: SheetScrollEdgeEffectProps) {
  if (isIOS) return <ProgressiveSheetBlur style={style} surface={surface} fadeStart={fadeStart} />;
  return (
    <AndroidScrollEdgeEffect
      style={style}
      surface={surface}
      androidBarCover={androidBarCover}
      androidBottomColor={androidBottomColor}
    />
  );
}
