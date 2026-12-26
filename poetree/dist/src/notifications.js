export function createNotifications({
  request,
  button,
  safe,
  show,
  panel,
  account,
  accountMenu,
  run,
  redraw,
}) {
  let unread = false,
    items = [],
    cursor = null,
    loading = false,
    timer;
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  function updateBadge(rows) {
    const next = rows.some((item) => !item.read);
    if (next !== unread) {
      unread = next;
      redraw();
    }
  }
  async function poll() {
    if (!account() || document.hidden) return;
    try {
      const data = await request("/notifications", { authenticated: true });
      updateBadge(data.notifications);
    } catch {
      /* The next visible refresh retries the request. */
    }
  }
  function start() {
    clearInterval(timer);
    timer = setInterval(poll, 30000);
    void poll();
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void poll();
  });
  function content() {
    return (
      (items
        .map(
          (item, index) =>
            '<article class="notification-row ' +
            (item.read ? "" : "unread") +
            '">' +
            '<button type="button" class="notification-open" data-a="openNotification:' +
            index +
            '">' +
            "<span><strong>" +
            safe(item.actorName) +
            "</strong> " +
            safe(item.label) +
            "</span><small>" +
            date.format(new Date(item.createdAt)) +
            (item.read ? "" : " · Unread") +
            "</small></button>" +
            (!item.read ? button("readNotification:" + index, "Mark read", "link") : "") +
            "</article>",
        )
        .join("") || "<p>No notifications yet.</p>") +
      (cursor ? button("moreNotifications", "Load older notifications", "outline") : "")
    );
  }
  async function open(more = false) {
    if (!account()) return accountMenu();
    if (loading) return;
    loading = true;
    if (!more) {
      items = [];
      cursor = null;
      show("Notifications", '<p role="status">Loading notifications…</p>', "notifications-dialog");
    }
    const heading = panel.querySelector("#heading");
    try {
      const data = await request(
        "/notifications" + (more && cursor ? "?" + new URLSearchParams({ cursor }) : ""),
        { authenticated: true },
      );
      if (!heading.isConnected || !panel.open) return;
      items = more ? [...items, ...data.notifications] : data.notifications;
      cursor = data.cursor;
      updateBadge(items);
      show("Notifications", content(), "notifications-dialog");
    } catch (error) {
      if (heading.isConnected)
        show(
          "Notifications",
          "<p>" +
            safe(error.message) +
            "</p>" +
            button("liveNotifications", "Try again", "outline"),
        );
    } finally {
      loading = false;
    }
  }
  async function mark(index, navigate = false) {
    const item = items[Number(index)];
    if (!item) return;
    try {
      if (!item.read) {
        await request("/notifications/read", {
          method: "POST",
          authenticated: true,
          body: { entry: item.entry },
        });
        item.read = true;
        updateBadge(items);
      }
      if (navigate) {
        const allowed = [
          "readPoem:",
          "readComments:",
          "publicProfile:",
          "liveThread:",
          "competition:",
        ];
        if (item.target === "liveInbox" || allowed.some((prefix) => item.target.startsWith(prefix)))
          run(item.target);
      } else if (panel.classList.contains("notifications-dialog"))
        show("Notifications", content(), "notifications-dialog");
    } catch (error) {
      if (panel.open)
        show(
          "Notifications",
          "<p>" +
            safe(error.message) +
            "</p>" +
            button("liveNotifications", "Try again", "outline"),
        );
    }
  }
  return {
    open,
    start,
    hasUnread: () => unread,
    actions: {
      liveNotifications: () => open(),
      moreNotifications: () => open(true),
      openNotification: (index) => mark(index, true),
      readNotification: (index) => mark(index),
    },
  };
}
