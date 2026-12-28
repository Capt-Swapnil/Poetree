const reasons = {
  harassment: "Harassment or bullying",
  hate: "Hateful content",
  sexual: "Sexual content",
  violence: "Violence or threats",
  spam: "Spam or scams",
  copyright: "Copyright concern",
  other: "Something else",
};
const statuses = {
  open: "Open",
  hidden: "Content hidden",
  restored: "Content restored",
  dismissed: "Dismissed",
  all: "All reports",
};

export function createModeration({
  request,
  button,
  safe,
  show,
  panel,
  account,
  accountMenu,
  verifyCountry,
}) {
  let draft,
    activeReport,
    decision,
    busy = false;
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  const eligible = () => {
    if (!account()) {
      accountMenu();
      return false;
    }
    if (!account().country) {
      verifyCountry();
      return false;
    }
    return true;
  };
  const options = (items, selected) =>
    Object.entries(items)
      .map(
        ([id, label]) =>
          '<option value="' +
          id +
          '"' +
          (selected === id ? " selected" : "") +
          ">" +
          label +
          "</option>",
      )
      .join("");
  function report(encoded) {
    if (!eligible()) return;
    let target;
    try {
      target = JSON.parse(decodeURIComponent(encoded));
    } catch {
      return;
    }
    draft = { ...target, id: crypto.randomUUID() };
    show(
      "Report " + target.kind,
      '<form id="report-content" class="form"><p>The reported content and any attached image will be shared privately with moderators. Other members cannot see your report or who sent it.</p><label>Reason<select name="reason" required><option value="">Choose a reason</option>' +
        options(reasons) +
        '</select></label><label>Additional details<textarea name="details" rows="3" maxlength="1000" placeholder="Help us understand the concern" dir="auto"></textarea></label><p class="moderation-error" role="alert" hidden></p><button class="primary" type="submit">Send report</button></form>',
      "moderation-dialog",
    );
  }
  async function send(form) {
    if (busy || !draft) return;
    busy = true;
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
      await request("/reports", {
        method: "POST",
        authenticated: true,
        body: {
          ...draft,
          reason: form.elements.reason.value,
          details: form.elements.details.value.trim(),
        },
      });
      if (form.isConnected)
        show(
          "Report received",
          "<p>Thank you. Your report has been sent privately to the moderation team for review.</p><p>You can also ignore or block the poet through their profile.</p>" +
            button("close", "Done", "primary"),
          "moderation-dialog",
        );
    } catch (error) {
      if (form.isConnected) {
        const label = form.querySelector(".moderation-error");
        label.hidden = false;
        label.textContent = error.message;
      }
    } finally {
      busy = false;
      submit.disabled = false;
    }
  }
  async function queue(status = "open", cursor = "") {
    if (!eligible()) return;
    show("Moderation reports", "<p>Loading reports…</p>", "moderation-dialog");
    const heading = panel.querySelector("#heading");
    try {
      const data = await request(
        "/admin/reports?" + new URLSearchParams({ status, ...(cursor ? { cursor } : {}) }),
        { authenticated: true },
      );
      if (!heading.isConnected || !panel.open) return;
      show(
        "Moderation reports",
        '<p>Reports and evidence are private. Review the content before deciding what action to take.</p><form id="moderation-filter" class="form"><label>Report status<select name="status">' +
          options(statuses, status) +
          '</select></label><button type="submit" class="outline">Show reports</button></form><div class="moderation-queue">' +
          (data.reports
            .map(
              (row) =>
                '<article class="moderation-row">' +
                button(
                  "moderationReport:" + row.id,
                  "<strong>" +
                    safe(row.summary) +
                    "</strong><span>" +
                    safe(row.kind) +
                    " · " +
                    safe(reasons[row.reason] || row.reason) +
                    "</span><small>" +
                    safe(statuses[row.status]) +
                    " · " +
                    date.format(new Date(row.createdAt)) +
                    "</small>",
                  "list",
                ) +
                "</article>",
            )
            .join("") || "<p>No reports on this page.</p>") +
          "</div>" +
          (data.cursor
            ? button(
                "moreModeration:" +
                  encodeURIComponent(JSON.stringify({ status, cursor: data.cursor })),
                "Next page",
                "outline",
              )
            : ""),
        "moderation-dialog",
      );
    } catch (error) {
      if (heading.isConnected)
        show(
          "Moderation reports",
          '<p role="alert">' + safe(error.message) + "</p>",
          "moderation-dialog",
        );
    }
  }
  async function detail(id) {
    if (!eligible()) return;
    show("Review report", "<p>Loading evidence…</p>", "moderation-dialog");
    const heading = panel.querySelector("#heading");
    try {
      const data = await request("/admin/reports/" + id, { authenticated: true });
      if (!heading.isConnected || !panel.open) return;
      activeReport = data.report;
      decision = null;
      const report = data.report,
        snapshot = data.snapshot;
      show(
        "Review report",
        button("adminReports", "Report queue", "link") +
          (snapshot.authorId
            ? button("accountModeration:" + snapshot.authorId, "Review author account", "outline")
            : "") +
          "<p><strong>" +
          safe(statuses[report.status]) +
          "</strong> · " +
          safe(report.kind) +
          " · " +
          date.format(new Date(report.createdAt)) +
          "</p><h3>" +
          safe(reasons[report.reason]) +
          "</h3><p>Reported by " +
          safe(report.reporterName) +
          "</p>" +
          (report.details
            ? '<p class="moderation-copy" dir="auto">' + safe(report.details) + "</p>"
            : "") +
          '<section class="moderation-evidence"><h3>Reported content</h3><p>By ' +
          safe(snapshot.authorName || "Poetree member") +
          "</p>" +
          (snapshot.title ? '<h4 dir="auto">' + safe(snapshot.title) + "</h4>" : "") +
          '<p class="moderation-copy" dir="auto">' +
          safe(snapshot.body || "(Image only)") +
          "</p>" +
          (data.hasImage
            ? '<div id="report-image">' +
              button("reviewReportImage:" + id, "View reported image", "outline") +
              "</div>"
            : "") +
          '</section><form id="moderation-decision" class="form"><label>Decision<select name="action" required><option value="">Choose an action</option><option value="hide">Hide content</option><option value="dismiss">Dismiss report</option><option value="restore">Restore content</option></select></label><label>Review note<textarea name="note" rows="3" maxlength="1000" required dir="auto"></textarea></label><p>Hiding removes content from public or chat views. The evidence and this decision remain in the moderation record.</p><p class="moderation-error" role="alert" hidden></p><button class="primary" type="submit">Save decision</button></form>' +
          button("moderationReport:" + id, "Reload report", "link") +
          "<h3>Review history</h3>" +
          (data.history
            .map(
              (item) =>
                '<article class="moderation-history"><strong>' +
                safe(item.action) +
                "</strong> · " +
                safe(item.moderatorName) +
                "<small>" +
                date.format(new Date(item.createdAt)) +
                '</small><p class="moderation-copy" dir="auto">' +
                safe(item.note) +
                "</p></article>",
            )
            .join("") || "<p>No decisions yet.</p>"),
        "moderation-dialog",
      );
    } catch (error) {
      if (heading.isConnected)
        show(
          "Review report",
          '<p role="alert">' + safe(error.message) + "</p>",
          "moderation-dialog",
        );
    }
  }
  async function review(form) {
    if (busy || !activeReport) return;
    busy = true;
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    const action = form.elements.action.value,
      note = form.elements.note.value.trim(),
      id = activeReport.id;
    if (!decision || decision.action !== action || decision.note !== note)
      decision = { id: crypto.randomUUID(), action, note, revision: activeReport.revision };
    try {
      await request("/admin/reports/" + id, {
        method: "POST",
        authenticated: true,
        body: decision,
      });
      if (form.isConnected) await detail(id);
    } catch (error) {
      if (form.isConnected) {
        const label = form.querySelector(".moderation-error");
        label.hidden = false;
        label.textContent = error.message;
      }
    } finally {
      busy = false;
      submit.disabled = false;
    }
  }
  async function image(id) {
    const node = panel.querySelector("#report-image");
    if (!node || activeReport?.id !== id) return;
    try {
      const data = await request("/admin/reports/" + id + "/image", { authenticated: true }),
        url = new URL(data.url);
      if (!node.isConnected || activeReport?.id !== id) return;
      if (url.protocol !== "https:" || !url.hostname.endsWith(".amazonaws.com"))
        throw Error("Image unavailable.");
      const img = document.createElement("img");
      img.alt = "Reported image";
      img.src = data.url;
      node.replaceChildren(img);
    } catch (error) {
      if (node.isConnected) node.textContent = error.message;
    }
  }
  return {
    send,
    review,
    filter: (form) => queue(form.elements.status.value),
    actions: {
      reportContent: report,
      adminReports: () => queue(),
      moderationReport: detail,
      reviewReportImage: image,
      moreModeration: (encoded) => {
        try {
          const next = JSON.parse(decodeURIComponent(encoded));
          return queue(next.status, next.cursor);
        } catch {
          return;
        }
      },
    },
  };
}
