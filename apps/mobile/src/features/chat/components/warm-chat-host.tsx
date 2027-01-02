import { useIsFocused } from "expo-router";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, BackHandler, type ColorValue, StyleSheet, useWindowDimensions, View } from "react-native";
import { KeyboardController } from "react-native-keyboard-controller";
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useThemeColor } from "heroui-native/hooks";
import { noteChatOpened } from "@/features/quick-actions/model/recent-agents";
import { useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import { findChatAgent, sameAgentApartFromMessage } from "@/features/workspace/model/directory-agents";
import type { MobileAgent } from "@/features/workspace/model/workspace-types";
import { useReducedMotion } from "@/shared/lib/motion";
import { holdUpdates, releaseUpdates } from "@/shared/lib/motion-hold";
import { EASE_OUT } from "@/shared/lib/motion-values";
import { isAndroid } from "@/shared/lib/platform";
import { END_X } from "@/shared/lib/text-direction";
import { MobileChatView } from "./agent-chat-view";
import { ChatActiveContext } from "./chat-active-context";

const MAX_WARM_CHATS = 2;
const CLOSE_EXIT_MS = 180;

interface WarmChatEntry {
  key: string;
  agentId: string;
  serverId: string | null;
  lastUsed: number;
}

interface WarmChatState {
  activeKey: string | null;
  entries: WarmChatEntry[];
}

let seq = 0;
let state: WarmChatState = { activeKey: null, entries: [] };
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getState(): WarmChatState {
  return state;
}

function chatKey(agentId: string, serverId: string | null): string {
  return `${serverId ?? ""}:${agentId}`;
}

export function openWarmChat(agentId: string, serverId?: string | null): boolean {
  if (!isAndroid) return false;
  const normalizedServerId = serverId ?? null;
  const key = chatKey(agentId, normalizedServerId);
  const existing = state.entries.find(
    (entry) =>
      entry.key === key ||
      (entry.agentId === agentId && (normalizedServerId === null || entry.serverId === null)),
  );
  const resolvedKey = existing ? (normalizedServerId !== null ? key : existing.key) : key;
  const resolvedServerId = normalizedServerId ?? existing?.serverId ?? null;
  const nextEntry: WarmChatEntry = {
    key: resolvedKey,
    agentId,
    serverId: resolvedServerId,
    lastUsed: ++seq,
  };
  const nextEntries = [
    ...state.entries.filter((entry) => entry.key !== resolvedKey && entry.key !== existing?.key),
    nextEntry,
  ];
  nextEntries.sort((a, b) => b.lastUsed - a.lastUsed);
  const kept = nextEntries.slice(0, MAX_WARM_CHATS);
  state = { activeKey: resolvedKey, entries: kept };
  notify();
  return true;
}

export function closeWarmChat(): void {
  if (state.activeKey === null) return;
  void KeyboardController.dismiss();
  state = { ...state, activeKey: null };
  notify();
}

export function clearWarmChats(keepServerId?: string): void {
  const nextEntries = keepServerId
    ? state.entries.filter((entry) => entry.serverId === null || entry.serverId === keepServerId)
    : [];
  const nextActive =
    state.activeKey && nextEntries.some((entry) => entry.key === state.activeKey) ? state.activeKey : null;
  if (nextActive === state.activeKey && nextEntries.length === state.entries.length) return;
  state = { activeKey: nextActive, entries: nextEntries };
  notify();
}

export function evictInactiveWarmChats(): void {
  if (state.entries.length === 0) return;
  const nextEntries = state.activeKey
    ? state.entries.filter((entry) => entry.key === state.activeKey)
    : [];
  if (nextEntries.length === state.entries.length) return;
  state = { ...state, entries: nextEntries };
  notify();
}

export function isWarmChatOpen(): boolean {
  return isAndroid && state.activeKey !== null;
}

export function isWarmChatShowing(agentId: string, serverId?: string | null): boolean {
  if (!isAndroid || state.activeKey === null) return false;
  const active = state.entries.find((entry) => entry.key === state.activeKey);
  if (!active || active.agentId !== agentId) return false;
  if (serverId == null) return true;
  return active.serverId === null || active.serverId === serverId;
}

export function useWarmChatActive(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isAndroid && state.activeKey !== null,
    () => false,
  );
}

function sameChatAgent(previous: MobileAgent | undefined, next: MobileAgent | undefined): boolean {
  return previous !== undefined && next !== undefined && sameAgentApartFromMessage(previous, next);
}

function WarmChatSlot({
  entry,
  active,
  superseded,
  background,
  reducedMotion,
  slideDistance,
  onLeave,
}: {
  entry: WarmChatEntry;
  active: boolean;
  superseded: boolean;
  background: ColorValue;
  reducedMotion: boolean;
  slideDistance: number;
  onLeave: () => void;
}) {
  const agent = useMobileWorkspaceSelector(
    (current) => findChatAgent(current.agents, entry.agentId, entry.serverId ?? undefined, current.activeServer.id),
    sameChatAgent,
  );
  const agentId = agent?.id;
  const wasActiveRef = useRef(active);
  const holdingRef = useRef(false);
  const progress = useSharedValue(active ? 1 : 0);
  const [closing, setClosing] = useState(false);
  const [prevActive, setPrevActive] = useState(active);
  if (prevActive !== active) {
    setPrevActive(active);
    if (active || superseded || reducedMotion) {
      if (closing) setClosing(false);
    } else {
      setClosing(true);
    }
  } else if (closing && (superseded || reducedMotion)) {
    setClosing(false);
  }

  const endMotionHold = useCallback(() => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    releaseUpdates();
  }, []);

  const finishExit = useCallback(() => {
    endMotionHold();
    if (!wasActiveRef.current) setClosing(false);
  }, [endMotionHold]);

  useEffect(() => endMotionHold, [endMotionHold]);

  useLayoutEffect(() => {
    const wasActive = wasActiveRef.current;
    wasActiveRef.current = active;
    if (active) {
      cancelAnimation(progress);
      endMotionHold();
      progress.set(1);
    } else if (superseded || reducedMotion) {
      cancelAnimation(progress);
      endMotionHold();
      progress.set(0);
    } else if (wasActive) {
      cancelAnimation(progress);
      if (!holdingRef.current) {
        holdingRef.current = true;
        holdUpdates();
      }
      progress.set(
        withTiming(0, { duration: CLOSE_EXIT_MS, easing: EASE_OUT }, (finished) => {
          if (finished) scheduleOnRN(finishExit);
        }),
      );
    }
  }, [active, superseded, reducedMotion, progress, endMotionHold, finishExit]);

  const slotStyle = useAnimatedStyle(() => {
    const value = progress.get();
    return {
      opacity: value === 0 ? 0 : 1,
      transform: [{ translateX: (1 - value) * slideDistance * END_X }],
    };
  }, [slideDistance]);

  useEffect(() => {
    if (active && agentId) noteChatOpened(agentId);
  }, [active, agentId]);

  if (!agent) return null;
  return (
    <ChatActiveContext value={active}>
      <Animated.View
        collapsable={false}
        renderToHardwareTextureAndroid={isAndroid && closing}
        pointerEvents={active ? "auto" : "none"}
        accessibilityElementsHidden={!active}
        importantForAccessibility={active ? "auto" : "no-hide-descendants"}
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: background },
          active ? styles.activeLayer : closing ? styles.closingLayer : styles.hiddenLayer,
          slotStyle,
        ]}
      >
        <MobileChatView agent={agent} onLeave={onLeave} />
      </Animated.View>
    </ChatActiveContext>
  );
}

export function WarmChatOverlay({ children }: { children: ReactNode }) {
  const snapshot = useSyncExternalStore(subscribe, getState, getState);
  const isFocused = useIsFocused();
  const reducedMotion = useReducedMotion();
  const { width } = useWindowDimensions();
  const background = useThemeColor("background");
  const activeServerId = useMobileWorkspaceSelector((current) => current.activeServer.id);
  const warmOpen = isAndroid && snapshot.activeKey !== null;
  const lastServerId = useRef(activeServerId);

  useEffect(() => {
    if (lastServerId.current === activeServerId) return;
    lastServerId.current = activeServerId;
    clearWarmChats(activeServerId);
  }, [activeServerId]);

  useEffect(() => {
    if (!isAndroid) return;
    const sub = AppState.addEventListener("memoryWarning", () => {
      evictInactiveWarmChats();
    });
    return () => {
      sub.remove();
      state = { activeKey: null, entries: [] };
    };
  }, []);

  useEffect(() => {
    if (!isAndroid || !isFocused || snapshot.activeKey === null) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      closeWarmChat();
      return true;
    });
    return () => sub.remove();
  }, [isFocused, snapshot.activeKey]);

  const onLeave = useCallback(() => closeWarmChat(), []);

  if (!isAndroid) return <>{children}</>;
  return (
    <View style={styles.root}>
      <View
        style={styles.root}
        pointerEvents={warmOpen ? "none" : "auto"}
        accessibilityElementsHidden={warmOpen}
        importantForAccessibility={warmOpen ? "no-hide-descendants" : "auto"}
      >
        <ChatActiveContext value={!warmOpen}>{children}</ChatActiveContext>
      </View>
      {snapshot.entries.length > 0 ? (
        <View
          pointerEvents={warmOpen ? "auto" : "none"}
          accessibilityElementsHidden={!warmOpen}
          importantForAccessibility={warmOpen ? "auto" : "no-hide-descendants"}
          style={StyleSheet.absoluteFill}
        >
          {snapshot.entries.map((entry) => (
            <WarmChatSlot
              key={entry.key}
              entry={entry}
              active={entry.key === snapshot.activeKey}
              superseded={warmOpen && entry.key !== snapshot.activeKey}
              background={background}
              reducedMotion={reducedMotion}
              slideDistance={width}
              onLeave={onLeave}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  activeLayer: { zIndex: 2 },
  closingLayer: { zIndex: 1 },
  hiddenLayer: { zIndex: 0 },
});
