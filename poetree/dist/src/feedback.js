export const feedbackAddress = "poetreecaptain@gmail.com";

export function buildFeedbackDraft({ kind, title, details }, pageUrl) {
  if (!["Bug report", "Suggestion"].includes(kind)) throw Error("Choose a feedback type.");
  if (typeof title !== "string" || typeof details !== "string")
    throw Error("Describe your feedback.");
  title = title.trim().replace(/[\r\n]+/g, " ");
  details = details.trim();
  if (!title || title.length > 120 || !details || details.length > 1500)
    throw Error("Add a title up to 120 characters and details up to 1,500 characters.");
  const page = new URL(pageUrl);
  const subject = "Poetree " + kind.toLowerCase() + ": " + title;
  const body = details + "\n\nPage: " + page.origin + page.pathname;
  return {
    subject,
    body,
    text: "Subject: " + subject + "\n\n" + body,
    url:
      "mailto:" +
      feedbackAddress +
      "?subject=" +
      encodeURIComponent(subject) +
      "&body=" +
      encodeURIComponent(body),
  };
}

export function createFeedback({ show, safe, button, panel, toast, beforeOpen }) {
  let draft;
  function open() {
    beforeOpen();
    show(
      "Help Poetree grow",
      '<p>Found a bug or have an idea? Send it to <a href="mailto:' +
        feedbackAddress +
        '">' +
        feedbackAddress +
        "</a>.</p>" +
        '<form id="feedback-form" class="form"><label>Feedback type<select name="kind"><option>Bug report</option><option>Suggestion</option></select></label><label>Title<input name="title" required maxlength="120" placeholder="A short summary"></label><label>Details<textarea name="details" required maxlength="1500" rows="5" placeholder="Tell us what happened and what you expected, or describe your idea."></textarea></label><p class="account-helper">Prepare a draft, then review and send it in your email app. You can attach screenshots there.</p><p role="alert" class="account-error" hidden></p><button type="submit" class="primary">Prepare email</button></form>',
      "feedback-dialog",
    );
  }
  function prepare(form) {
    if (!form.reportValidity()) return;
    try {
      draft = buildFeedbackDraft(Object.fromEntries(new FormData(form)), location.href);
      show(
        "Your feedback is ready",
        "<p>Open the draft in your email app and press Send there.</p><p><strong>To:</strong> " +
          feedbackAddress +
          '</p><a class="primary feedback-email" href="' +
          safe(draft.url) +
          '">Open email draft</a>' +
          '<details class="feedback-fallback"><summary>Prefer to copy your feedback?</summary><p>Copy this into an email to ' +
          feedbackAddress +
          '.</p><textarea readonly aria-label="Feedback to copy" rows="7">' +
          safe(draft.text) +
          "</textarea>" +
          button("copyFeedback", "Copy feedback", "outline") +
          "</details>" +
          button("feedback", "Write another", "link"),
        "feedback-dialog",
      );
    } catch (error) {
      const alert = form.querySelector('[role="alert"]');
      alert.hidden = false;
      alert.textContent = error.message;
    }
  }
  async function copy() {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft.text);
      toast("Feedback copied");
    } catch {
      const field = panel.querySelector('[aria-label="Feedback to copy"]');
      field?.focus();
      field?.select();
      toast("Select and copy the feedback text");
    }
  }
  return { open, prepare, copy };
}
