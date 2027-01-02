import { ConnectedRoute } from "@/features/agents/screens/connected-screen";
import { WarmChatOverlay } from "@/features/chat/components/warm-chat-host";

export default function ConnectedScreenRoute() {
  return (
    <WarmChatOverlay>
      <ConnectedRoute />
    </WarmChatOverlay>
  );
}
