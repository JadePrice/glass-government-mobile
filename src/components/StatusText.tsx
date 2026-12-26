import React, { useEffect, useRef } from "react";
import { AccessibilityInfo, Platform, Text, type TextProps } from "react-native";

function plainText(children: React.ReactNode): string {
  return React.Children.toArray(children)
    .map((c) => (typeof c === "string" || typeof c === "number" ? String(c) : ""))
    .join("")
    .trim();
}

export interface StatusTextProps extends TextProps {
  /** Words to speak, when they differ from the words on screen. */
  spoken?: string;
  /** False for text that is part of the screen from the start: only later changes are spoken. */
  speakFirst?: boolean;
  children?: React.ReactNode;
}

/**
 * Text that a screen reader speaks when it appears or changes, such as "Saved".
 * Android does this through accessibilityLiveRegion. iOS ignores that setting,
 * so there the words are announced directly, after whatever is being read.
 */
export function StatusText({ spoken, speakFirst = true, children, ...rest }: StatusTextProps) {
  const message = spoken ?? plainText(children);
  const last = useRef<string | null>(speakFirst ? null : message);

  useEffect(() => {
    if (message === last.current) return;
    last.current = message;
    if (Platform.OS === "ios" && message) {
      AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
    }
  }, [message]);

  return (
    <Text accessibilityLiveRegion="polite" {...rest}>
      {children}
    </Text>
  );
}
