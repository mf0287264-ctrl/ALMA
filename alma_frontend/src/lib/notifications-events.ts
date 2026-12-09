export const NOTIFY_UPDATED_EVENT = "alma:notifications-updated";

export function emitNotificationsUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(NOTIFY_UPDATED_EVENT));
  }
}
