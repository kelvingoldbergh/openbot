import { useIsFocused } from "expo-router";
import { createContext, useContext } from "react";

export const ChatActiveContext = createContext<boolean | null>(null);

export function useChatIsFocused(): boolean {
  const active = useContext(ChatActiveContext);
  const focused = useIsFocused();
  return active === null ? focused : active && focused;
}

export function useChatHeldHidden(): boolean {
  const active = useContext(ChatActiveContext);
  return active === false;
}
