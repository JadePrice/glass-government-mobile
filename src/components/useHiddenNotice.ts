import { useCallback, useEffect, useState } from "react";
import { getAppDb } from "../data/db";
import { getHiddenNotice, hideNotice, showNoticeAgain } from "../data/hiddenNotices";

/**
 * Whether the reader closed a notice. `closedWith` is undefined until the saved
 * choice is read (show nothing yet), null when the notice is open. Without a
 * key the choice lasts only as long as the screen.
 */
export function useHiddenNotice(key?: string) {
  const [closedWith, setClosedWith] = useState<string | null | undefined>(key ? undefined : null);

  useEffect(() => {
    if (!key) return;
    let active = true;
    setClosedWith(undefined);
    void (async () => {
      const saved = await getAppDb()
        .then((db) => getHiddenNotice(db, key))
        .catch(() => null);
      if (active) setClosedWith(saved);
    })();
    return () => {
      active = false;
    };
  }, [key]);

  const hide = useCallback(
    (value = "1") => {
      setClosedWith(value);
      if (key) void getAppDb().then((db) => hideNotice(db, key, value)).catch(() => {});
    },
    [key],
  );
  const show = useCallback(() => {
    setClosedWith(null);
    if (key) void getAppDb().then((db) => showNoticeAgain(db, key)).catch(() => {});
  }, [key]);

  return { closedWith, hide, show };
}
