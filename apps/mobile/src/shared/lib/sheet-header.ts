import { isAndroid } from "@/shared/lib/platform";

export const sheetHeaderInsetOptions = {};

export const ANDROID_FORM_SHEET_ROUTES = new Set([
  "message-actions",
  "hidden-chats",
  "deleted-chats",
  "pinned-messages",
  "thread-rename",
  "channel-thread-rename",
  "section-form",
  "library-folders",
  "schedule-filter",
  "schedule-month",
  "browser-tabs",
  "browser-tabs/[agentId]",
  "remote-desktop-stats",
  "dashboard-icon",
  "channel-actions",
  "channel-actions/[channelId]",
  "context-usage",
  "context-usage/[agentId]",
  "thread-model",
  "email-mailboxes",
  "queued-messages",
  "channel-waits",
  "vault-request",
  "extension-sign-in",
  "memory-changes",
]);

export function isAndroidFormSheetRoute(segment: string): boolean {
  return ANDROID_FORM_SHEET_ROUTES.has(segment);
}

export function isSheetHeader(options: { statusBarTranslucent?: boolean }) {
  return isAndroid && options.statusBarTranslucent === false;
}
