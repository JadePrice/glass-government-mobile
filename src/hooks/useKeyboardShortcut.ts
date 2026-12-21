import { useEffect } from "react";

export interface KeyboardShortcutHandlers {
  onFind?: () => void;
  onEscape?: () => void;
}

/**
 * Non-intrusive hardware keyboard shortcuts (`Cmd/Ctrl+F`, `Escape`) for
 * iPadOS, macOS, and web when `window.addEventListener` is available.
 */
export function useKeyboardShortcut(handlers: KeyboardShortcutHandlers): void {
  const { onFind, onEscape } = handlers;

  useEffect(() => {
    const win =
      typeof globalThis !== "undefined"
        ? (globalThis as {
            addEventListener?: (type: string, fn: (e: unknown) => void) => void;
            removeEventListener?: (type: string, fn: (e: unknown) => void) => void;
          })
        : null;
    if (!win || typeof win.addEventListener !== "function") return;

    const onKeyDown = (raw: unknown) => {
      const event = raw as {
        key?: string;
        metaKey?: boolean;
        ctrlKey?: boolean;
        preventDefault?: () => void;
      } | null;
      if ((event?.metaKey || event?.ctrlKey) && event?.key?.toLowerCase() === "f") {
        if (onFind) {
          event.preventDefault?.();
          onFind();
        }
        return;
      }
      if (event?.key === "Escape" && onEscape) {
        onEscape();
      }
    };

    win.addEventListener("keydown", onKeyDown);
    return () => {
      win.removeEventListener?.("keydown", onKeyDown);
    };
  }, [onFind, onEscape]);
}
