/** The local reminder to follow up on a records request. Nothing leaves the device. */
interface NotificationsModule {
  requestPermissionsAsync?: () => Promise<{ status: string }>;
  scheduleNotificationAsync?: (input: unknown) => Promise<string>;
  cancelScheduledNotificationAsync?: (id: string) => Promise<void>;
  SchedulableTriggerInputTypes?: { DATE: unknown };
}

function load(): NotificationsModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-notifications") as NotificationsModule;
  } catch {
    return null;
  }
}

export async function scheduleFoiaFollowUp(
  agencyName: string,
  subject: string,
  fireAtIso: string,
): Promise<string | null> {
  const n = load();
  const date = new Date(fireAtIso);
  if (!n?.scheduleNotificationAsync || !Number.isFinite(date.getTime())) return null;
  try {
    if (n.requestPermissionsAsync && (await n.requestPermissionsAsync()).status !== "granted") {
      return null;
    }
    return await n.scheduleNotificationAsync({
      content: {
        title: "Open Records Follow-Up",
        body: `Time to follow up with ${agencyName}: ${subject}`,
      },
      trigger: { type: n.SchedulableTriggerInputTypes?.DATE ?? "date", date },
    });
  } catch {
    return null;
  }
}

export async function cancelFoiaFollowUp(id: string | null | undefined): Promise<void> {
  if (!id) return;
  await load()?.cancelScheduledNotificationAsync?.(id).catch(() => {});
}
