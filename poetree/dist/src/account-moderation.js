export function createAccountModeration({ request, show, button, safe, panel, account }) {
  let current;
  async function open(id = "") {
    if (!account()?.isModerator) return;
    if (!id)
      return show(
        "Account moderation",
        '<form id="account-review-lookup" class="form"><label>Poet account ID<input name="poet" required maxlength="128"></label><button class="primary">Find account</button></form><p>Open a report to review its author directly.</p>',
        "moderation-dialog",
      );
    try {
      current = await request("/admin/accounts/" + encodeURIComponent(id), { authenticated: true });
      show(
        "Account moderation",
        "<h3>" +
          safe(current.name) +
          "</h3><p>Status: " +
          safe(current.state) +
          "</p><p>" +
          safe(current.reason) +
          '</p><form id="account-review-action" class="form"><label>Action<select name="action"><option value="suspend">Suspend temporarily</option><option value="ban">Ban indefinitely</option><option value="restore">Restore access</option></select></label><label>Suspension duration in hours<input name="hours" type="number" min="1" max="720" value="24" required></label><label>Reason shown to the member<textarea name="note" minlength="10" maxlength="1000" required></textarea></label><p>Sign in again before reviewing an account. Existing published content stays visible unless hidden separately through its report. A ban does not prevent someone creating another account.</p><p role="alert" hidden></p><button type="submit" class="primary">Save account action</button></form>' +
          button("accountModeration:" + id, "Reload", "link") +
          "<h3>Review history</h3>" +
          current.history
            .map(
              (row) =>
                "<p><strong>" +
                safe(row.action) +
                "</strong> · " +
                safe(new Date(row.createdAt).toLocaleString()) +
                "<br>" +
                safe(row.note) +
                "</p>",
            )
            .join(""),
        "moderation-dialog",
      );
    } catch (error) {
      show(
        "Account moderation",
        '<p role="alert">' + safe(error.message) + "</p>",
        "moderation-dialog",
      );
    }
  }
  async function save(form) {
    if (!current || form.dataset.busy) return;
    form.dataset.busy = "true";
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    const target = current;
    try {
      await request("/admin/accounts/" + target.id, {
        method: "POST",
        authenticated: true,
        body: {
          id: crypto.randomUUID(),
          revision: target.revision,
          action: form.elements.action.value,
          hours: Number(form.elements.hours.value),
          note: form.elements.note.value.trim(),
        },
      });
      if (form.isConnected) await open(target.id);
    } catch (error) {
      if (form.isConnected) {
        const alert = form.querySelector('[role="alert"]');
        alert.hidden = false;
        alert.textContent = error.message;
      }
    } finally {
      delete form.dataset.busy;
      submit.disabled = false;
    }
  }
  return {
    open,
    save,
    lookup: (form) => open(form.elements.poet.value.trim()),
    actions: { accountModeration: open },
  };
}
