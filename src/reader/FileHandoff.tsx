import React, { useEffect, useState } from "react";
import { canPreviewFile, previewFile, shareFile } from "../data/files";
import { Fallback, type FallbackAction } from "./Fallback";
import { articleFor } from "./registry";

/**
 * Download-only files (docx, xlsx, zip, tiff...) after a verified download
 * (owner decision D4): the system preview when the platform can show the type
 * (Quick Look on iOS, a viewer app on Android), and the share sheet for
 * "Open in..." and saving to Files. The app never renders these itself.
 */
export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface FileHandoffProps {
  uri: string;
  title: string;
  ext: string;
  mime: string;
  bytes?: number | null;
  extraActions?: FallbackAction[];
  /** Injected in tests. */
  ops?: {
    canPreview: (uri: string, mime?: string) => Promise<boolean>;
    preview: (uri: string, o: { title?: string; mimeType?: string }) => Promise<void>;
    share: (uri: string, o: { mimeType?: string; title?: string }) => Promise<boolean>;
  };
}

const defaultOps = { canPreview: canPreviewFile, preview: previewFile, share: shareFile };

export function FileHandoff({ uri, title, ext, mime, bytes, extraActions = [], ops = defaultOps }: FileHandoffProps) {
  const [previewable, setPreviewable] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    ops
      .canPreview(uri, mime || undefined)
      .then((ok) => active && setPreviewable(ok))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [uri, mime, ops]);

  const type = ext.toUpperCase();
  const size = formatBytes(bytes);
  const actions: FallbackAction[] = [];
  if (previewable) {
    actions.push({
      key: "preview",
      label: "Open with the system viewer",
      hint: `Shows the ${type} file outside the app.`,
      onPress: () => {
        ops.preview(uri, { title, mimeType: mime || undefined }).catch(() => setProblem("The system viewer could not open this file."));
      },
    });
  }
  actions.push({
    key: "share",
    label: "Open in another app or save",
    hint: "Opens the share sheet.",
    onPress: () => {
      ops
        .share(uri, { mimeType: mime || undefined, title })
        .then((ok) => {
          if (!ok) setProblem("Sharing is not available on this device.");
        })
        .catch(() => setProblem("The share sheet could not open this file."));
    },
  });

  const message =
    problem ??
    `This is ${articleFor(type)} ${type} file${size ? ` (${size})` : ""}, saved and checked on this device. The app does not show this type itself; open it with ${
      previewable ? "the system viewer or " : ""
    }another app.`;
  return <Fallback message={message} actions={[...actions, ...extraActions]} />;
}
