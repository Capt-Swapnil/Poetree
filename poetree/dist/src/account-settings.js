import { cognitoRequest, hasSelfServiceSession, signOut, startAuth } from "./auth.js";

const noticeKey = "poetree.account.notice";
export function accountNotice() {
  const notice = sessionStorage.getItem(noticeKey);
  sessionStorage.removeItem(noticeKey);
  return (
    {
      password: "Your password was updated. Sign in with your new password.",
      email: "Your new email was verified. Sign in with your new email address.",
      signedout: "You have been signed out on all devices.",
      deletion:
        "Account deletion was requested. Access has been disabled while your data is removed in the background.",
      partial:
        "Your account change was saved, but signing out other devices could not be confirmed. Sign in again to review your security settings.",
    }[notice] || ""
  );
}

export function createAccountSettings({
  request,
  button,
  safe,
  show,
  account,
  showPage,
  isPageActive,
  onDeleted,
}) {
  let generation = 0;
  let settings,
    busy = false,
    pendingDestination = "your new email address";
  const policies = { everyone: "Everyone", following: "Poets I follow", nobody: "Nobody" };
  const select = (name, value) =>
    '<select name="' +
    name +
    '">' +
    Object.entries(policies)
      .map(
        ([id, label]) =>
          '<option value="' +
          id +
          '"' +
          (id === value ? " selected" : "") +
          ">" +
          label +
          "</option>",
      )
      .join("") +
    "</select>";
  const problem = (form) => form.querySelector('[role="alert"]');
  const fresh = () =>
    settings?.recentAuthentication &&
    Date.now() / 1000 <= settings.freshUntil &&
    hasSelfServiceSession();
  async function open(message = "") {
    const ticket = ++generation;
    if (!account())
      return showPage(
        "<p>Sign in to manage your own account settings. This link never shares another member’s private settings.</p>" +
          button("login", "Log in", "primary"),
      );
    showPage('<p role="status">Loading settings…</p>');
    try {
      settings = await request("/account/settings", { authenticated: true });
      if (hasSelfServiceSession()) {
        try {
          const user = await cognitoRequest("GetUser");
          settings.email =
            user.UserAttributes.find((attribute) => attribute.Name === "email")?.Value ||
            settings.email;
        } catch {
          settings.recentAuthentication = false;
        }
      }
      if (ticket !== generation || !isPageActive()) return;
      const ids = [
        ...new Set([...(account().ignoredUsers || []), ...(account().blockedUsers || [])]),
      ].slice(0, 30);
      showPage(
        button("reviewPolicies", "Policies and acknowledgements", "list") +
          '<section class="settings-section"><h3>Support and privacy</h3><p>For account help, privacy requests or moderation appeals, email <a href="mailto:poetreecaptain@gmail.com">poetreecaptain@gmail.com</a>.</p></section>' +
          (account().restriction?.state && account().restriction.state !== "active"
            ? '<section class="settings-section settings-danger"><h3>Account ' +
              safe(account().restriction.state) +
              "</h3><p>" +
              safe(account().restriction.reason) +
              "</p><p>" +
              (account().restriction.state === "suspended"
                ? "Suspension ends " +
                  safe(new Date(account().restriction.until * 1000).toLocaleString()) +
                  ". "
                : "") +
              "You can review privacy settings or delete your account. Contact the operator to appeal.</p></section>"
            : "") +
          (message ? '<p role="status">' + safe(message) + "</p>" : "") +
          '<section class="settings-section"><h3>Your profile</h3><p>Update your pen name, picture and bio.</p>' +
          button("edit", "Edit profile", "outline") +
          "</section>" +
          '<section class="settings-section"><h3>Username and profile link</h3><p>' +
          (account().username
            ? safe(location.origin + "/" + account().username)
            : "Choose a unique username for your public profile.") +
          "</p><p>Old username links keep working and stay reserved for you, including after account deletion. You can switch back to a name you previously used.</p>" +
          button(
            "chooseUsername",
            account().username ? "Change username" : "Choose username",
            "outline",
          ) +
          "</section>" +
          '<section class="settings-section"><h3>Messaging and privacy</h3><form id="account-preferences" class="form"><label>Who can start a new private conversation with you?' +
          select("dmPolicy", settings.dmPolicy) +
          "</label><p>Existing conversations stay open. Use block on a poet’s profile to stop an existing conversation.</p><label>Who can send you new group invitations?" +
          select("groupInvites", settings.groupInvites) +
          '</label><label class="settings-check"><input name="privateImages" type="checkbox"' +
          (settings.privateImages ? " checked" : "") +
          '> Images in private chats</label><p>Turning this off blocks image sharing in your direct messages and hides group-chat images. Public room images are unaffected.</p><p class="account-error" role="alert" hidden></p><button type="submit" class="primary">Save privacy settings</button></form></section>' +
          '<section class="settings-section"><h3>Security</h3><p>Sign-in email: <strong>' +
          safe(settings.email) +
          "</strong></p><p>Sign in again before changing sensitive account details.</p>" +
          button("settingsReauth", "Sign in again", "outline") +
          (fresh()
            ? '<div class="profile-controls">' +
              button("settingsPassword", "Change password", "outline") +
              button("settingsEmail", "Change email", "outline") +
              button("settingsVerifyEmail", "Enter email verification code", "link") +
              button("settingsRevoke", "Sign out all devices", "link") +
              "</div>"
            : "<p>Reauthentication unlocks password and email changes.</p>") +
          "</section>" +
          '<section class="settings-section"><h3>Ignored and blocked poets</h3>' +
          (ids
            .map((id) =>
              button("publicProfile:" + id, "View poet and manage ignore/block controls", "list"),
            )
            .join("") || "<p>No ignored or blocked poets.</p>") +
          "</section>" +
          '<section class="settings-section settings-danger"><h3>Delete account</h3><p>Permanently remove your account and content.</p>' +
          button("settingsDelete", "Review account deletion", "outline") +
          "</section>",
      );
    } catch (error) {
      if (ticket === generation && isPageActive())
        showPage(
          '<p role="alert">' +
            safe(error.message) +
            "</p>" +
            button("settingsReauth", "Sign in again", "outline"),
        );
    }
  }
  async function save(form) {
    if (busy) return;
    busy = true;
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
      await request("/account/settings", {
        method: "PUT",
        authenticated: true,
        body: {
          dmPolicy: form.elements.dmPolicy.value,
          groupInvites: form.elements.groupInvites.value,
          privateImages: form.elements.privateImages.checked,
        },
      });
      if (form.isConnected) await open("Privacy settings saved.");
    } catch (error) {
      if (form.isConnected) {
        problem(form).hidden = false;
        problem(form).textContent = error.message;
      }
    } finally {
      busy = false;
      submit.disabled = false;
    }
  }
  function password() {
    if (!fresh()) return open("Sign in again to change your password.");
    show(
      "Change password",
      '<form id="account-password" class="form"><label>Current password<input name="current" type="password" autocomplete="current-password" required maxlength="256"></label><label>New password<input name="next" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></label><label>Confirm new password<input name="confirm" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></label><p>Use at least 12 characters. You will be signed out after changing your password.</p><p class="account-error" role="alert" hidden></p><button class="primary" type="submit">Update password</button></form>',
      "settings-dialog",
    );
  }
  function email() {
    if (!fresh()) return open("Sign in again to change your email.");
    show(
      "Change email",
      '<form id="account-email" class="form"><label>New email address<input name="email" type="email" autocomplete="email" maxlength="254" required></label><p>Your current email stays active until you verify the new address with the code we send.</p><p class="account-error" role="alert" hidden></p><button class="primary" type="submit">Send verification code</button></form>',
      "settings-dialog",
    );
  }
  function verify() {
    if (!fresh()) return open("Sign in again to verify your new email.");
    show(
      "Verify new email",
      '<form id="account-email-code" class="form"><p>Enter the code sent to ' +
        safe(pendingDestination) +
        '.</p><label>Verification code<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="12" required></label><p class="account-error" role="alert" hidden></p><button class="primary" type="submit">Verify email</button></form>' +
        button("settingsResendEmail", "Resend code", "link"),
      "settings-dialog",
    );
  }
  async function finishSecurity(notice) {
    try {
      await request("/account/security/revoke", { method: "POST", authenticated: true });
    } catch {
      if (notice === "signedout")
        return open("Signing out other devices could not be confirmed. Sign in again and retry.");
      notice = "partial";
    }
    sessionStorage.setItem(noticeKey, notice);
    signOut();
  }
  async function security(form, type) {
    if (!fresh()) return open("Sign in again before changing your password or email.");
    if (busy) return;
    busy = true;
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
      if (type === "password") {
        if (form.elements.next.value !== form.elements.confirm.value)
          throw Error("The new passwords do not match.");
        await cognitoRequest("ChangePassword", {
          PreviousPassword: form.elements.current.value,
          ProposedPassword: form.elements.next.value,
        });
        form.reset();
        await finishSecurity("password");
      } else if (type === "email") {
        const result = await cognitoRequest("UpdateUserAttributes", {
          UserAttributes: [{ Name: "email", Value: form.elements.email.value.trim() }],
        });
        pendingDestination =
          result.CodeDeliveryDetailsList?.find((item) => item.AttributeName === "email")
            ?.Destination || "your new email address";
        if (form.isConnected) verify();
      } else {
        await cognitoRequest("VerifyUserAttribute", {
          AttributeName: "email",
          Code: form.elements.code.value.trim(),
        });
        form.reset();
        await finishSecurity("email");
      }
    } catch (error) {
      if (form.isConnected) {
        problem(form).hidden = false;
        problem(form).textContent = error.message;
      }
    } finally {
      busy = false;
      submit.disabled = false;
    }
  }
  function remove() {
    if (!fresh()) return open("Sign in again before requesting permanent account deletion.");
    show(
      "Delete your account?",
      '<form id="account-delete" class="form"><p>This permanently removes your profile, poems, comments, messages, images and sign-in account. Owned public rooms and groups close, and hosted competitions are cancelled.</p><p>Unused Leaves, profile unlocks and Premium access are lost. Limited accounting records and moderation evidence may be retained. Already downloaded copies cannot be recalled.</p><p>Access is disabled immediately. Content removal continues in the background. This cannot be undone.</p><label>Type DELETE to confirm<input name="confirmation" autocomplete="off" required pattern="DELETE"></label><p class="account-error" role="alert" hidden></p><button class="primary" type="submit">Permanently delete account</button></form>' +
        button("accountSettings", "Keep my account", "outline"),
      "settings-dialog settings-danger",
    );
  }
  async function deleteAccount(form) {
    if (busy) return;
    busy = true;
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
      await request("/account/delete", {
        method: "POST",
        authenticated: true,
        body: { confirmation: form.elements.confirmation.value },
      });
      onDeleted();
      sessionStorage.setItem(noticeKey, "deletion");
      signOut();
    } catch (error) {
      if (form.isConnected) {
        problem(form).hidden = false;
        problem(form).textContent = error.message;
      }
    } finally {
      busy = false;
      submit.disabled = false;
    }
  }
  return {
    open,
    save,
    deleteAccount,
    security,
    actions: {
      accountSettings: () => open(),
      settingsReauth: () => startAuth("reauth"),
      settingsPassword: password,
      settingsEmail: email,
      settingsVerifyEmail: verify,
      settingsDelete: remove,
      settingsRevoke: () => finishSecurity("signedout"),
      settingsResendEmail: async () => {
        try {
          await cognitoRequest("GetUserAttributeVerificationCode", { AttributeName: "email" });
          verify();
        } catch (error) {
          show(
            "Email verification",
            '<p role="alert">' +
              safe(error.message) +
              "</p>" +
              button("accountSettings", "Account settings", "outline"),
            "settings-dialog",
          );
        }
      },
    },
  };
}
