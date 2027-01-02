import { avatarHeadColor, avatarStyleForSeed } from "@openbot/brand/bloub-avatar";
import { type AvatarMood, avatarMoodIsBusy, avatarMoodPresentation } from "@openbot/brand/bloub-avatar-motion";
import type { AvatarColor, AvatarHue } from "@openbot/contracts/ipc";
import { Canvas, Picture } from "@shopify/react-native-skia";
import { Image } from "expo-image";
import { useThemeColor } from "heroui-native/hooks";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PixelRatio, StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  convertToRGBA,
  type DerivedValue,
  Easing,
  ReduceMotion,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { usePlushFrame } from "@/features/agents/components/use-plush-frame";
import { loadedPlushArt, loadPlushArt, plushPixels } from "@/features/agents/model/plush/plush-assets";
import { type PlushArt, recordPlush } from "@/features/agents/model/plush/plush-draw";
import { PLUSH_BODY_SCALE } from "@/features/agents/model/plush/plush-felt";
import { type PlushGeometry, plushGeometry } from "@/features/agents/model/plush/plush-frames";
import {
  type AvatarPart,
  discardFailedPlushPicture,
  loadPlushPicture,
  type PlushPictureSpec,
  plushPictureName,
  savedPlushPicture,
} from "@/features/agents/model/plush/plush-picture";
import { useAgentMood } from "@/features/workspace/components/use-agent-activity";
import {
  DISCONNECTED_APPEARANCE,
  useConnectionAppearance,
} from "@/features/workspace/components/use-connection-appearance";
import { useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import { showsOnline } from "@/features/workspace/model/server-status";
import { pageMovesOnUI, useAppDrawerShownOnUI } from "@/features/servers/components/app-drawer-activity";
import { useLoopingMotionPreference, useMotionPreference } from "@/shared/lib/motion";
import { isAndroid } from "@/shared/lib/platform";
import { useAppActive } from "@/shared/lib/use-app-active";
import { useScreenFocusedWhile } from "@/shared/lib/use-screen-focused-while";
import { AgentPhoto, type AgentPhotoProps } from "./agent-photo";

interface BloubAvatarProps extends AgentPhotoProps {
  agentId: string;
  hue: AvatarHue | null;
  color?: AvatarColor | null;
  seed: string;
  size?: number;
  animateIdle?: boolean;
  paused?: boolean;
  thinkingDots?: boolean;
}

type PlushTransition = "pop" | "cut";

export function BloubAvatar({
  activityMood,
  ...props
}: BloubAvatarProps & {
  activityMood?: AvatarMood;
}) {
  if (activityMood !== undefined) return <LiveBloubAvatar {...props} activityMood={activityMood} />;
  return <ChatBloubAvatar {...props} />;
}

function ChatBloubAvatar(props: BloubAvatarProps) {
  return <LiveBloubAvatar {...props} activityMood={useAgentMood(props.agentId)} />;
}

function LiveBloubAvatar({ activityMood, ...props }: BloubAvatarProps & { activityMood: AvatarMood }) {
  const serverId = useMobileWorkspaceSelector(
    (workspace) => props.serverId ?? workspace.agents.find((agent) => agent.id === props.agentId)?.serverId,
  );
  const disconnected = useMobileWorkspaceSelector(
    (workspace) => !workspace.servers.some((server) => server.id === serverId && showsOnline(server)),
  );
  return (
    <BloubAvatarPreview
      {...props}
      serverId={serverId}
      disconnected={disconnected}
      mood={disconnected ? "idle" : activityMood}
    />
  );
}

interface AvatarPreviewOptions {
  mood?: AvatarMood;
  transition?: PlushTransition;
}

export const BloubAvatarPreview = memo(function BloubAvatarPreview(
  props: Omit<BloubAvatarProps, "agentId"> & AgentPhotoProps & AvatarPreviewOptions,
) {
  const size = props.size ?? 54;
  return (
    <AgentPhoto {...props} size={size}>
      <PlushAvatar
        seed={props.seed}
        hue={props.hue}
        color={props.color ?? null}
        size={size}
        mood={props.mood}
        thinkingDots={props.thinkingDots}
        animateIdle={props.animateIdle}
        paused={props.paused}
        disconnected={props.disconnected}
        transition={props.transition}
      />
    </AgentPhoto>
  );
});

const PlushAvatar = memo(function PlushAvatar({
  seed,
  hue,
  color,
  size,
  mood = "idle",
  thinkingDots = true,
  animateIdle = true,
  paused = false,
  disconnected = false,
  transition = "cut",
}: {
  seed: string;
  hue: AvatarHue | null;
  color: AvatarColor | null;
  size: number;
  mood?: AvatarMood;
  thinkingDots?: boolean;
  animateIdle?: boolean;
  paused?: boolean;
  disconnected?: boolean;
  transition?: PlushTransition;
}) {
  const facesMove = useMotionPreference("agentFaces");
  const facesLoop = useLoopingMotionPreference("agentFaces");
  const wantsMotion = facesLoop && !paused && !disconnected && (avatarMoodIsBusy(mood) || animateIdle);
  const focused = useScreenFocusedWhile(wantsMotion);
  const animate = wantsMotion && focused;
  // Android uses cached PlushPicture to avoid SkiaTextureView surface churn.
  const usesLiveCanvas = !isAndroid;
  const [liveState, setLiveState] = useState(usesLiveCanvas && animate);
  if (usesLiveCanvas && animate && !liveState) setLiveState(true);
  const live = usesLiveCanvas && liveState;
  const [canvasReady, setCanvasReady] = useState(false);
  const handleCanvasReady = useCallback(() => setCanvasReady(true), []);
  if (!live && canvasReady) setCanvasReady(false);
  const { shown, style: popStyle } = usePlushPop(seed, hue, color, transition === "pop" && facesMove);
  const appearance = useConnectionAppearance(disconnected);
  const [saturated, setSaturated] = useState(!disconnected);
  useAnimatedReaction(
    () => appearance.get().saturation >= 1,
    (full, previous) => {
      if (full !== previous) scheduleOnRN(setSaturated, full);
    },
  );
  const settling = live && !wantsMotion && !disconnected;
  const [stillShown, setStillShown] = useState(false);
  const showStill = useCallback(() => setStillShown(true), []);
  if (!settling && stillShown) setStillShown(false);
  if (settling && stillShown && saturated) setLiveState(false);
  const appearanceStyle = useAnimatedStyle(() => ({ opacity: appearance.get().opacity }));
  const saturation = useDerivedValue(() => appearance.get().saturation);
  const drawn = size * PLUSH_BODY_SCALE;
  const pixels = plushPixels(drawn, PixelRatio.get());
  const isFlat = avatarStyleForSeed(shown.seed) === "flat";
  const androidLayered =
    isAndroid && !isFlat && mood !== "asleep" && mood !== "failed" && !disconnected;
  const hasDecor =
    androidLayered &&
    ((thinkingDots && (mood === "working" || mood === "connecting")) || mood === "waiting");
  const baseLayerKey = `${shown.seed}|${shown.hue ?? ""}|${shown.color ?? ""}|${mood}|${thinkingDots ? 1 : 0}|${size}|${pixels}`;
  const [loadedHeadKey, setLoadedHeadKey] = useState<string | null>(null);
  const [loadedEyesKey, setLoadedEyesKey] = useState<string | null>(null);
  const [loadedDecorKey, setLoadedDecorKey] = useState<string | null>(null);
  const handleHeadLoaded = useCallback(() => setLoadedHeadKey(baseLayerKey), [baseLayerKey]);
  const handleEyesLoaded = useCallback(() => setLoadedEyesKey(baseLayerKey), [baseLayerKey]);
  const handleDecorLoaded = useCallback(() => setLoadedDecorKey(baseLayerKey), [baseLayerKey]);
  const layersReady =
    androidLayered &&
    loadedHeadKey === baseLayerKey &&
    loadedEyesKey === baseLayerKey &&
    (!hasDecor || loadedDecorKey === baseLayerKey);
  useEffect(() => {
    if (!isAndroid || disconnected || isFlat) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      const baseSpec = {
        seed: shown.seed,
        hue: shown.hue,
        color: shown.color,
        thinkingDots,
        size,
        pixels,
        saturation: 1,
      };
      if (mood === "idle") {
        void loadPlushPicture({ ...baseSpec, mood: "idle", part: "head" });
        void loadPlushPicture({ ...baseSpec, mood: "idle", part: "eyes-layer" });
        void loadPlushPicture({ ...baseSpec, mood: "working" });
        void loadPlushPicture({ ...baseSpec, mood: "working", part: "head" });
        void loadPlushPicture({ ...baseSpec, mood: "working", part: "eyes-layer" });
        if (thinkingDots) void loadPlushPicture({ ...baseSpec, mood: "working", part: "decor" });
      } else if (mood === "working" || mood === "connecting" || mood === "waiting") {
        void loadPlushPicture({ ...baseSpec, mood, part: "head" });
        void loadPlushPicture({ ...baseSpec, mood, part: "eyes-layer" });
        if (thinkingDots || mood === "waiting") void loadPlushPicture({ ...baseSpec, mood, part: "decor" });
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [disconnected, isFlat, mood, pixels, shown.color, shown.hue, shown.seed, size, thinkingDots]);
  const picture = (
    <PlushPicture
      seed={shown.seed}
      hue={shown.hue}
      color={shown.color}
      mood={mood}
      thinkingDots={thinkingDots}
      size={size}
      pixels={pixels}
      saturation={disconnected ? DISCONNECTED_APPEARANCE.saturation : 1}
      onDisplay={settling ? showStill : undefined}
    />
  );
  const eyeMode: EyeMotionMode =
    mood === "working" || mood === "connecting"
      ? "thinking"
      : mood === "waiting"
        ? "notify"
        : mood === "idle" || mood === "responded"
          ? "idle"
          : "none";
  return (
    <Animated.View pointerEvents="none" style={[{ width: size, height: size }, appearanceStyle]}>
      <Animated.View
        style={[
          { position: "absolute", left: (size - drawn) / 2, top: (size - drawn) / 2, width: drawn, height: drawn },
          popStyle,
        ]}
      >
        {isFlat ? (
          <FlatBreath amount={animate ? avatarMoodPresentation(mood).breathe : 0} size={drawn}>
            {picture}
          </FlatBreath>
        ) : (
          <PlushMotion
            active={animate}
            keepMotion={wantsMotion}
            busy={avatarMoodIsBusy(mood)}
            waiting={mood === "waiting"}
            eyeMode={androidLayered ? eyeMode : "none"}
            size={drawn}
          >
            {({ eyeStyle, decorStyle }) => (
              <>
                {settling || !live || !canvasReady ? (
                  <View style={[StyleSheet.absoluteFill, layersReady && { opacity: 0 }]}>{picture}</View>
                ) : null}
                {androidLayered ? (
                  <View style={[StyleSheet.absoluteFill, !layersReady && { opacity: 0 }]}>
                    <PlushPicture
                      seed={shown.seed}
                      hue={shown.hue}
                      color={shown.color}
                      mood={mood}
                      thinkingDots={thinkingDots}
                      size={size}
                      pixels={pixels}
                      saturation={1}
                      part="head"
                      onImageLoad={handleHeadLoaded}
                    />
                    <Animated.View
                      style={[
                        StyleSheet.absoluteFill,
                        { transformOrigin: "50% 48%" },
                        eyeStyle,
                      ]}
                    >
                      <PlushPicture
                        seed={shown.seed}
                        hue={shown.hue}
                        color={shown.color}
                        mood={mood}
                        thinkingDots={thinkingDots}
                        size={size}
                        pixels={pixels}
                        saturation={1}
                        part="eyes-layer"
                        onImageLoad={handleEyesLoaded}
                      />
                    </Animated.View>
                    {hasDecor ? (
                      <Animated.View style={[StyleSheet.absoluteFill, decorStyle]}>
                        <PlushPicture
                          seed={shown.seed}
                          hue={shown.hue}
                          color={shown.color}
                          mood={mood}
                          thinkingDots={thinkingDots}
                          size={size}
                          pixels={pixels}
                          saturation={1}
                          part="decor"
                          onImageLoad={handleDecorLoaded}
                        />
                      </Animated.View>
                    ) : null}
                  </View>
                ) : null}
                {live ? (
                  <View style={[StyleSheet.absoluteFill, !canvasReady && { opacity: 0 }]}>
                    <PlushCanvas
                      seed={shown.seed}
                      hue={shown.hue}
                      color={shown.color}
                      mood={mood}
                      thinkingDots={thinkingDots}
                      size={size}
                      pixels={pixels}
                      animate={animate}
                      wantsMotion={wantsMotion}
                      saturation={saturation}
                      onReady={handleCanvasReady}
                    />
                  </View>
                ) : null}
              </>
            )}
          </PlushMotion>
        )}
      </Animated.View>
    </Animated.View>
  );
});

const BREATH_MS = 1300;
const PLUSH_BOB_MS = 720;
const PLUSH_TILT_MS = 1280;
const PLUSH_IDLE_MS = 1800;
const PLUSH_LOOK_LOOP_MS = 4500;
const BLINK_PERIOD_IDLE_MS = 3600;
const BLINK_PERIOD_BUSY_MS = 4200;
const BLINK_DURATION_MS = 170;

type EyeMotionMode = "idle" | "thinking" | "notify" | "none";

function PlushMotion({
  active,
  keepMotion = active,
  busy,
  waiting = false,
  eyeMode = "none",
  size,
  children,
}: {
  active: boolean;
  keepMotion?: boolean;
  busy: boolean;
  waiting?: boolean;
  eyeMode?: EyeMotionMode;
  size: number;
  children: (styles: {
    eyeStyle: ReturnType<typeof useAnimatedStyle>;
    decorStyle: ReturnType<typeof useAnimatedStyle>;
  }) => ReactNode;
}) {
  const bobY = useSharedValue(0);
  const tilt = useSharedValue(0);
  const squash = useSharedValue(0);
  const eyeX = useSharedValue(0);
  const eyeY = useSharedValue(0);
  const eyeScaleX = useSharedValue(1);
  const eyeScaleY = useSharedValue(1);
  const decorOpacity = useSharedValue(1);
  const strength = useSharedValue(0);
  const phaseMs = useSharedValue(0);
  const busyValue = useSharedValue(busy);
  const waitingValue = useSharedValue(waiting);
  const eyeModeValue = useSharedValue<EyeMotionMode>(eyeMode);
  useEffect(() => {
    busyValue.set(busy);
    waitingValue.set(waiting);
    eyeModeValue.set(eyeMode);
  }, [busy, waiting, eyeMode, busyValue, waitingValue, eyeModeValue]);
  const wasKeepMotion = useRef(false);
  const drawerShown = useAppDrawerShownOnUI();
  const appActive = useAppActive();
  const motionClock = useFrameCallback(({ timeSincePreviousFrame }) => {
    if (pageMovesOnUI.get() || (isAndroid && drawerShown.get())) return;
    const dt = Math.min(Math.max(timeSincePreviousFrame ?? 16, 0), 48);
    const nextMs = phaseMs.get() + dt;
    phaseMs.set(nextMs);
    const s = strength.get();
    const smooth = Math.min(1, dt / 90);
    const isBusy = busyValue.get();
    const isWaiting = waitingValue.get();
    const currentEyeMode = eyeModeValue.get();
    let targetBob: number;
    let targetTilt: number;
    let targetSquash: number;
    if (isBusy) {
      const lift = Math.max(2, size * 0.065);
      const bobPhase = ((nextMs % PLUSH_BOB_MS) / PLUSH_BOB_MS) * Math.PI * 2;
      const tiltPeriod = PLUSH_TILT_MS * 2;
      const tiltPhase = ((nextMs % tiltPeriod) / tiltPeriod) * Math.PI * 2;
      targetBob = -lift * (1 - Math.cos(bobPhase)) * 0.5;
      targetTilt = 4.5 * Math.sin(tiltPhase);
      targetSquash = (1 - Math.cos(bobPhase)) * 0.5;
    } else if (isWaiting) {
      const waitLift = Math.max(1.2, size * 0.04);
      const bobPhase = ((nextMs % 3000) / 3000) * Math.PI * 2;
      const tiltPhase = ((nextMs % 3800) / 3800) * Math.PI * 2;
      targetBob = -waitLift * (1 - Math.cos(bobPhase)) * 0.5;
      targetTilt = 2.8 * Math.sin(tiltPhase);
      targetSquash = (1 - Math.cos(bobPhase)) * 0.35;
    } else {
      const idleLift = Math.max(0.8, size * 0.025);
      const idlePeriod = PLUSH_IDLE_MS * 2;
      const bobPhase = ((nextMs % idlePeriod) / idlePeriod) * Math.PI * 2;
      targetBob = -idleLift * (1 - Math.cos(bobPhase)) * 0.5;
      targetTilt = 0;
      targetSquash = (1 - Math.cos(bobPhase)) * 0.2;
    }
    bobY.set(bobY.get() + (targetBob * s - bobY.get()) * smooth);
    tilt.set(tilt.get() + (targetTilt * s - tilt.get()) * smooth);
    squash.set(squash.get() + (targetSquash * s - squash.get()) * smooth);

    if (currentEyeMode !== "none") {
      const lookPhase = ((nextMs % PLUSH_LOOK_LOOP_MS) / PLUSH_LOOK_LOOP_MS) * Math.PI * 2;
      const sinLook = Math.sin(lookPhase);
      let targetEyeX = 0;
      let targetEyeY = 0;
      let blinkPeriod = BLINK_PERIOD_IDLE_MS;
      if (currentEyeMode === "thinking") {
        targetEyeX = size * 0.105 * sinLook;
        targetEyeY = size * (-0.045 + 0.028 * Math.cos(lookPhase * 2));
        blinkPeriod = BLINK_PERIOD_BUSY_MS;
      } else if (currentEyeMode === "notify") {
        targetEyeX = size * 0.075 * sinLook;
        targetEyeY = size * (-0.02 + 0.02 * Math.cos(lookPhase * 2));
        blinkPeriod = BLINK_PERIOD_IDLE_MS;
      } else {
        targetEyeX = size * 0.058 * sinLook;
        targetEyeY = size * 0.02 * Math.sin(lookPhase * 2);
      }
      const targetScaleX = 1 - 0.08 * Math.abs(sinLook) * s;
      const blinkOffset = nextMs % blinkPeriod;
      const inBlink = nextMs > 900 && blinkOffset > blinkPeriod - BLINK_DURATION_MS;
      let targetScaleY = 1;
      if (inBlink) {
        const bp = (blinkOffset - (blinkPeriod - BLINK_DURATION_MS)) / BLINK_DURATION_MS;
        targetScaleY = 0.08 + 0.92 * Math.abs(Math.cos(bp * Math.PI));
      }
      eyeX.set(eyeX.get() + (targetEyeX * s - eyeX.get()) * smooth);
      eyeY.set(eyeY.get() + (targetEyeY * s - eyeY.get()) * smooth);
      eyeScaleX.set(eyeScaleX.get() + (targetScaleX - eyeScaleX.get()) * smooth);
      eyeScaleY.set(inBlink ? targetScaleY : eyeScaleY.get() + (1 - eyeScaleY.get()) * Math.min(1, dt / 60));
      decorOpacity.set(
        currentEyeMode === "thinking"
          ? 0.65 + 0.35 * (0.5 + 0.5 * Math.sin(((nextMs % 1200) / 1200) * Math.PI * 2))
          : 1,
      );
    }
  }, false);
  useEffect(() => {
    const running = active && appActive;
    if (running) {
      if (!wasKeepMotion.current) {
        phaseMs.set(0);
        strength.set(0);
      }
      strength.set(withTiming(1, { duration: 280, easing: Easing.out(Easing.cubic) }));
    } else if (!keepMotion) {
      strength.set(withTiming(0, { duration: 240, easing: Easing.inOut(Easing.sin) }));
      bobY.set(withTiming(0, { duration: 240, easing: Easing.inOut(Easing.sin) }));
      tilt.set(withTiming(0, { duration: 240, easing: Easing.inOut(Easing.sin) }));
      squash.set(withTiming(0, { duration: 240, easing: Easing.inOut(Easing.sin) }));
      eyeX.set(withTiming(0, { duration: 240, easing: Easing.inOut(Easing.sin) }));
      eyeY.set(withTiming(0, { duration: 240, easing: Easing.inOut(Easing.sin) }));
      eyeScaleX.set(withTiming(1, { duration: 240, easing: Easing.inOut(Easing.sin) }));
      eyeScaleY.set(withTiming(1, { duration: 180, easing: Easing.inOut(Easing.sin) }));
      decorOpacity.set(withTiming(1, { duration: 240 }));
    }
    wasKeepMotion.current = keepMotion;
    motionClock.setActive(running);
    return () => motionClock.setActive(false);
  }, [
    active,
    keepMotion,
    appActive,
    motionClock,
    phaseMs,
    strength,
    bobY,
    tilt,
    squash,
    eyeX,
    eyeY,
    eyeScaleX,
    eyeScaleY,
    decorOpacity,
  ]);
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateY: bobY.get() },
      { rotate: `${tilt.get()}deg` },
      { scaleX: 1 - squash.get() * 0.035 },
      { scaleY: 1 + squash.get() * 0.04 },
    ],
  }));
  const eyeStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: eyeX.get() },
      { translateY: eyeY.get() },
      { scaleX: eyeScaleX.get() },
      { scaleY: eyeScaleY.get() },
    ],
  }));
  const decorStyle = useAnimatedStyle(() => ({
    opacity: decorOpacity.get(),
  }));
  return <Animated.View style={[{ width: size, height: size }, style]}>{children({ eyeStyle, decorStyle })}</Animated.View>;
}

function FlatBreath({ amount, size, children }: { amount: number; size: number; children: ReactNode }) {
  const scale = useSharedValue(1);
  const appActive = useAppActive();
  useEffect(() => {
    if (amount <= 0 || !appActive) {
      scale.set(withTiming(1, { duration: 300 }));
      return;
    }
    const easing = Easing.inOut(Easing.sin);
    scale.set(
      withSequence(
        withTiming(1 - amount, { duration: BREATH_MS / 2, easing }),
        withRepeat(withTiming(1 + amount, { duration: BREATH_MS, easing }), -1, true),
      ),
    );
    return () => cancelAnimation(scale);
  }, [amount, appActive, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return <Animated.View style={[{ width: size, height: size }, style]}>{children}</Animated.View>;
}

function usePlushPop(seed: string, hue: AvatarHue | null, color: AvatarColor | null, pop: boolean) {
  const [shown, setShown] = useState({ seed, hue, color });
  const target = useRef({ seed, hue, color });
  target.current = { seed, hue, color };
  const scale = useSharedValue(1);
  const changed = shown.seed !== seed || shown.hue !== hue || shown.color !== color;
  useEffect(() => {
    if (!changed) return;
    if (!pop) {
      scale.set(1);
      setShown(target.current);
      return;
    }
    const swap = () => {
      setShown(target.current);
      scale.set(withSpring(1, { duration: 420, dampingRatio: 0.55, reduceMotion: ReduceMotion.Never }));
    };
    scale.set(
      withTiming(
        0,
        { duration: 225, easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.Never },
        (finished) => {
          if (finished) scheduleOnRN(swap);
        },
      ),
    );
  }, [changed, pop, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return { shown: changed && !pop ? { seed, hue, color } : shown, style };
}

function usePlushArt(shape: PlushGeometry["shape"], color: string, pixels: number): PlushArt | null {
  const key = `${shape}|${color}|${pixels}`;
  const ready = loadedPlushArt(shape, color, pixels);
  const [loaded, setLoaded] = useState<{ key: string; art: PlushArt } | null>(null);
  useEffect(() => {
    if (ready) return;
    let current = true;
    loadPlushArt(shape, color, pixels).then(
      (art) => {
        if (current) setLoaded({ key, art });
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [color, key, pixels, ready, shape]);
  return ready ?? (loaded?.key === key ? loaded.art : null);
}

function PlushCanvas({
  seed,
  hue,
  color,
  mood,
  thinkingDots,
  size,
  pixels,
  animate,
  wantsMotion = animate,
  saturation,
  onReady,
}: {
  seed: string;
  hue: AvatarHue | null;
  color: AvatarColor | null;
  mood: AvatarMood;
  thinkingDots: boolean;
  size: number;
  pixels: number;
  animate: boolean;
  wantsMotion?: boolean;
  saturation: DerivedValue<number>;
  onReady: () => void;
}) {
  const drawn = size * PLUSH_BODY_SCALE;
  const geometry = useMemo(() => plushGeometry(seed, mood, thinkingDots, size), [seed, mood, thinkingDots, size]);
  const art = usePlushArt(geometry.shape, avatarHeadColor(seed, hue, color), pixels);
  const [framesPlaying, setFramesPlaying] = useState(false);
  const frame = usePlushFrame(geometry, animate && art !== null, setFramesPlaying, wantsMotion && art !== null);
  const picture = useDerivedValue(() => recordPlush(frame.get(), art, drawn, saturation.get()));
  useEffect(() => {
    if (!art || (animate && !framesPlaying)) return;
    let frame2 = 0;
    const frame1 = requestAnimationFrame(() => {
      frame2 = requestAnimationFrame(() => onReady());
    });
    return () => {
      cancelAnimationFrame(frame1);
      if (frame2) cancelAnimationFrame(frame2);
    };
  }, [animate, art, framesPlaying, onReady]);
  if (!art) return null;
  return (
    <Canvas accessibilityElementsHidden accessible={false} pointerEvents="none" style={{ width: drawn, height: drawn }}>
      <Picture picture={picture} />
    </Canvas>
  );
}

function usePlushPicture(spec: PlushPictureSpec): string | null {
  const name = plushPictureName(spec);
  const known = savedPlushPicture(spec);
  const [loaded, setLoaded] = useState<{ name: string; uri: string } | null>(null);
  const { seed, hue, color, mood, thinkingDots, size, pixels, saturation, part } = spec;
  useEffect(() => {
    if (known) return;
    let current = true;
    void loadPlushPicture({ seed, hue, color, mood, thinkingDots, size, pixels, saturation, part }).then((uri) => {
      if (current && uri) setLoaded({ name, uri });
    });
    return () => {
      current = false;
    };
  }, [color, hue, known, mood, name, part, pixels, saturation, seed, size, thinkingDots]);
  return known ?? (loaded?.name === name ? loaded.uri : null);
}

function usePlushPictureRecovery(spec: PlushPictureSpec) {
  const wanted = useRef(spec);
  wanted.current = spec;
  const redrawn = useRef<string | null>(null);
  const [reloads, setReloads] = useState(0);
  const [lostPicture, setLostPicture] = useState<{ name: string } | null>(null);
  const lost = lostPicture?.name === plushPictureName(spec) && !savedPlushPicture(spec);
  const onLoad = () => {
    redrawn.current = null;
  };
  const onError = () => {
    const name = plushPictureName(spec);
    if (redrawn.current === name) return;
    redrawn.current = name;
    discardFailedPlushPicture(spec);
    void loadPlushPicture(spec).then((uri) => {
      if (plushPictureName(wanted.current) !== name) return;
      if (uri) {
        setReloads((count) => count + 1);
        return;
      }
      redrawn.current = null;
      setLostPicture({ name });
    });
  };
  return { reloads, lost, onLoad, onError };
}

function PlushPicture({
  seed,
  hue,
  color,
  mood,
  thinkingDots,
  size,
  pixels,
  saturation,
  part,
  tint,
  crossfade = false,
  keepsLast = false,
  onDisplay,
  onImageLoad,
}: PlushPictureSpec & {
  size: number;
  tint?: string;
  crossfade?: boolean;
  keepsLast?: boolean;
  onDisplay?: () => void;
  onImageLoad?: () => void;
}) {
  const spec = { seed, hue, color, mood, thinkingDots, size, pixels, saturation, part };
  const drawn = usePlushPicture(spec);
  const { reloads, lost, onLoad, onError } = usePlushPictureRecovery(spec);
  const side = size * PLUSH_BODY_SCALE;
  const identity = `${seed}|${hue ?? ""}|${color ?? ""}`;
  const last = useRef<{ identity: string; uri: string; tint: string | undefined } | null>(null);
  if (drawn) last.current = { identity, uri: drawn, tint };
  const shown = keepsLast || last.current?.identity === identity ? last.current : null;
  const handleLoad = () => {
    onLoad();
    onImageLoad?.();
  };
  return (
    <Image
      key={reloads}
      accessible={false}
      source={shown && !lost ? { uri: shown.uri } : null}
      recyclingKey={keepsLast ? null : identity}
      cachePolicy="memory"
      tintColor={shown?.tint}
      transition={crossfade ? 150 : 0}
      onLoad={handleLoad}
      onError={drawn ? onError : undefined}
      onDisplay={onDisplay}
      style={{ width: side, height: side }}
    />
  );
}

export const BloubAvatarThumbnail = memo(function BloubAvatarThumbnail(
  props: Omit<BloubAvatarProps, "agentId"> & AgentPhotoProps,
) {
  return (
    <AgentPhoto {...props} size={props.size ?? 48}>
      <AvatarThumbnail {...props} />
    </AgentPhoto>
  );
});

const PREPARE_DELAY_MS = 300;

export function usePreparedThumbnails(
  options: () => readonly { seed: string; size: number }[],
  hue: AvatarHue | null,
  color: AvatarColor | null,
) {
  useEffect(() => {
    let current = true;
    const prepare = async () => {
      for (const { seed, size } of options()) {
        if (!current) return;
        const pixels = plushPixels(size * PLUSH_BODY_SCALE, PixelRatio.get());
        await loadPlushPicture({ seed, hue, color, mood: "idle", size, pixels, saturation: 1 });
      }
    };
    const timer = setTimeout(() => void prepare(), PREPARE_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [color, hue, options]);
}

export const AvatarThumbnail = memo(function AvatarThumbnail({
  seed,
  hue,
  color = null,
  size = 48,
  disconnected = false,
  animateColor = false,
  keepsLast = false,
  part,
}: Omit<BloubAvatarProps, "agentId"> & {
  animateColor?: boolean;
  keepsLast?: boolean;
  part?: AvatarPart;
}) {
  const foreground = useThemeColor("foreground");
  const drawn = size * PLUSH_BODY_SCALE;
  return (
    <View
      pointerEvents="none"
      style={{ width: size, height: size, opacity: disconnected ? DISCONNECTED_APPEARANCE.opacity : 1 }}
    >
      <View style={{ position: "absolute", left: (size - drawn) / 2, top: (size - drawn) / 2 }}>
        <PlushPicture
          seed={seed}
          hue={hue}
          color={color}
          mood="idle"
          size={size}
          pixels={plushPixels(drawn, PixelRatio.get())}
          saturation={disconnected ? DISCONNECTED_APPEARANCE.saturation : 1}
          crossfade={animateColor}
          keepsLast={keepsLast}
          part={part}
          tint={part === "eyes" && avatarStyleForSeed(seed) === "flat" ? foreground : undefined}
        />
      </View>
    </View>
  );
});

function saturateColor(color: string, saturation: number) {
  if (saturation >= 1) return color;
  const [r, g, b, a] = convertToRGBA(color);
  const gray = r * 0.213 + g * 0.715 + b * 0.072;
  const channel = (value: number) => Math.round((gray + (value - gray) * saturation) * 255);
  return `rgba(${channel(r)}, ${channel(g)}, ${channel(b)}, ${a})`;
}

export function thumbnailColor(color: string, disconnected: boolean) {
  return disconnected ? saturateColor(color, DISCONNECTED_APPEARANCE.saturation) : color;
}
