import { isAndroid } from "@/shared/lib/platform";

export const sheetHeaderInsetOptions = {};

export function isSheetHeader(options: { statusBarTranslucent?: boolean }) {
  return isAndroid && options.statusBarTranslucent === false;
}
