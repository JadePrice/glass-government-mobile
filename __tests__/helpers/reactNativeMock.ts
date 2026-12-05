import React from "react";
export const Platform = {
  OS: "ios" as "ios" | "android",
  select: <T,>(obj: { ios?: T; android?: T; default?: T }): T | undefined =>
    obj.ios ?? obj.default,
};

export const AccessibilityInfo = {
  isReduceMotionEnabled: async () => false,
  addEventListener: () => ({ remove: () => {} }),
  announceForAccessibility: (_msg: string) => {},
  setAccessibilityFocus: (_node: number) => {},
};

export const Linking = {
  openURL: async (_url: string) => true,
  canOpenURL: async (_url: string) => true,
};

export const Share = {
  share: async () => ({ action: "sharedAction" }),
};

type AnyStyle = Record<string, unknown> | null | undefined | false | AnyStyle[];

function flattenStyle(style: AnyStyle): Record<string, unknown> {
  if (!style) return {};
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
  return style as Record<string, unknown>;
}

export const StyleSheet = {
  create: <T extends Record<string, unknown>>(styles: T): T => styles,
  flatten: flattenStyle,
  hairlineWidth: 1,
};

export const useColorScheme = () => "light";

export const View = "View";
export const Text = "Text";
// Like the real Pressable, accessible unless told otherwise, so role queries
// (@testing-library/react-native getByRole) see it.
export const Pressable = (props: Record<string, unknown>) =>
  React.createElement("Pressable", { accessible: true, ...props });
export const ScrollView = "ScrollView";
export const FlatList = "FlatList";
export const TextInput = "TextInput";
export const Modal = "Modal";
export const ActivityIndicator = "ActivityIndicator";
export const Image = "Image";


export const findNodeHandle = (_ref: unknown): number | null => null;
