export const Platform = {
  OS: "ios" as "ios" | "android",
  select: <T,>(obj: { ios?: T; android?: T; default?: T }): T | undefined =>
    obj.ios ?? obj.default,
};

export const AccessibilityInfo = {
  isReduceMotionEnabled: async () => false,
  addEventListener: () => ({ remove: () => {} }),
  announceForAccessibility: (_msg: string) => {},
};

export const Linking = {
  openURL: async (_url: string) => true,
  canOpenURL: async (_url: string) => true,
};

export const Share = {
  share: async () => ({ action: "sharedAction" }),
};

export const StyleSheet = {
  create: <T extends Record<string, unknown>>(styles: T): T => styles,
  hairlineWidth: 1,
};

export const useColorScheme = () => "light";

export const View = "View";
export const Text = "Text";
export const Pressable = "Pressable";
export const ScrollView = "ScrollView";
export const FlatList = "FlatList";
export const TextInput = "TextInput";
export const Modal = "Modal";
export const ActivityIndicator = "ActivityIndicator";
