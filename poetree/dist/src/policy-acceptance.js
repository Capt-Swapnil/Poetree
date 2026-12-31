export function createPolicyAcceptance({
  request,
  safe,
  button,
  show,
  panel,
  account,
  beforeOpen,
  accepted,
}) {
  let catalog,
    busy = false,
    generation = 0;
  function ensure() {
    if (account()?.policyAcceptance?.required === false) return true;
    void open();
    return false;
  }
  async function open(message = "") {
    if (!account()) return;
    beforeOpen();
    const current = ++generation;
    show("Our shared responsibility", "<p>Loading policies…</p>", "policy-dialog");
    try {
      const data = await request("/account/policies", { authenticated: true });
      if (current !== generation || !panel.open) return;
      catalog = data.catalog;
      account().policyAcceptance = data.acceptance;
      const links = catalog.documents
        .map(
          (doc) =>
            '<li><a target="_blank" rel="noopener" href="' +
            safe(doc.path) +
            '">' +
            safe(doc.title) +
            "</a><small>" +
            safe(doc.version) +
            "</small></li>",
        )
        .join("");
      const history = data.history.length
        ? "<details><summary>Your acknowledgements</summary><ul>" +
          data.history
            .map(
              (row) =>
                "<li>" +
                safe(row.bundleVersion) +
                ' · <time datetime="' +
                safe(row.acceptedAt) +
                '">' +
                safe(new Date(row.acceptedAt).toLocaleString()) +
                "</time></li>",
            )
            .join("") +
          "</ul></details>"
        : "";
      show(
        "Our shared responsibility",
        '<div class="policy-draft"><strong>Preview policies · Drafts for review</strong><p>Operator details and launch terms are still being finalized. This acknowledgement is not verified parental consent.</p></div>' +
          "<p>Be thoughtful with the words and images you share. You are responsible for your content. Member conversations do not represent Poetree’s endorsement.</p><p>Harassment, threats, scams and unlawful content are prohibited. You can report concerns and ignore or block a poet.</p>" +
          '<ul class="policy-documents">' +
          links +
          "</ul>" +
          (message ? '<p role="alert" class="account-error">' + safe(message) + "</p>" : "") +
          (data.acceptance.required
            ? '<form id="policy-acceptance" class="form"><label class="policy-check"><input type="checkbox" name="agreeToTerms" required><span>' +
              safe(catalog.statements.agreeToTerms) +
              '</span></label><label class="policy-check"><input type="checkbox" name="acknowledgePrivacy" required><span>' +
              safe(catalog.statements.acknowledgePrivacy) +
              '</span></label><p class="account-helper">Acceptance is required to publish, comment or chat. You can keep reading and manage your account without accepting.</p><p class="account-error" role="alert" hidden></p><button type="submit" class="primary">Accept and continue</button>' +
              button("dismissPolicies", "Not now", "link") +
              "</form>"
            : '<p class="policy-confirmed">Acknowledged on ' +
              safe(new Date(data.acceptance.acceptedAt).toLocaleString()) +
              ".</p>" +
              button("dismissPolicies", "Done", "primary")) +
          history,
        "policy-dialog",
      );
    } catch (error) {
      if (current !== generation || !panel.open) return;
      show(
        "Policies unavailable",
        '<p role="alert">' +
          safe(error.message) +
          "</p>" +
          button("reviewPolicies", "Try again", "primary"),
        "policy-dialog",
      );
    }
  }
  async function submit(form) {
    if (busy || !catalog || !form.reportValidity()) return;
    const payload = {
      bundleVersion: catalog.bundleVersion,
      contentHash: catalog.contentHash,
      language: catalog.language,
      agreeToTerms: form.elements.agreeToTerms.checked,
      acknowledgePrivacy: form.elements.acknowledgePrivacy.checked,
    };
    busy = true;
    for (const control of form.elements) control.disabled = true;
    try {
      const data = await request("/account/policies", {
        method: "POST",
        body: payload,
        authenticated: true,
      });
      account().policyAcceptance = data.acceptance;
      if (form.isConnected) panel.close();
      accepted();
    } catch (error) {
      if (!form.isConnected) return;
      if (error.code === "POLICY_VERSION_CHANGED") {
        await open(error.message);
        return;
      }
      const alert = form.querySelector('[role="alert"]');
      alert.hidden = false;
      alert.textContent = error.message;
    } finally {
      busy = false;
      for (const control of form.elements) control.disabled = false;
    }
  }
  return {
    ensure,
    open,
    submit,
    actions: {
      reviewPolicies: () => open(),
      dismissPolicies: () => {
        generation++;
        panel.close();
      },
    },
  };
}
