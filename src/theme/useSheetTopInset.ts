import { Platform } from "react-native";

function useStatusBarInset(): number {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-safe-area-context") as {
      useSafeAreaInsets?: () => { top?: number };
    };
    const insets = typeof mod?.useSafeAreaInsets === "function" ? mod.useSafeAreaInsets() : null;
    return insets?.top ?? 0;
  } catch {
    // Not available in unit tests
    return 0;
  }
}

/**
 * Space to leave above a Modal's content so the status bar does not cover it.
 *
 * - `"fullScreen"`: the modal fills the screen on both platforms.
 * - `"pageSheet"`: iOS shows a card that already starts below the status bar.
 *   Android ignores `presentationStyle` and fills the screen, so only it needs
 *   the space.
 */
export function useSheetTopInset(presentation: "fullScreen" | "pageSheet"): number {
  const top = useStatusBarInset();
  return presentation === "fullScreen" || Platform.OS === "android" ? top : 0;
}
