import { useNavigation } from "expo-router";
import { useCallback, useContext, useRef, useSyncExternalStore } from "react";
import { ChatActiveContext } from "@/features/chat/components/chat-active-context";

export function useScreenFocusedWhile(enabled: boolean): boolean {
  const navigation = useNavigation();
  const chatActive = useContext(ChatActiveContext);
  const focused = useRef(true);
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!enabled) return () => undefined;
      const update = (value: boolean) => {
        focused.current = value;
        notify();
      };
      update(navigation.isFocused());
      const removeFocus = navigation.addListener("focus", () => update(true));
      const removeBlur = navigation.addListener("blur", () => update(false));
      return () => {
        removeFocus();
        removeBlur();
      };
    },
    [enabled, navigation],
  );
  const navFocused = useSyncExternalStore(subscribe, () => !enabled || focused.current);
  return chatActive === null ? navFocused : chatActive && navFocused;
}
