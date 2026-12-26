const poetId = /^[A-Za-z0-9_-]{1,128}$/;
const number = new Intl.NumberFormat();
const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function createWallet({
  request,
  button,
  icon,
  safe,
  show,
  toast,
  panel,
  account,
  accountMenu,
  verifyCountry,
  setLeaves,
}) {
  const requests = new Map();
  let busy = false;

  const leafCount = (value) => number.format(value) + " Leaves";
  const walletPath = "/account/wallet";

  function display(data, error = "") {
    const balance = Number(data.leaves);
    show(
      "Leaves wallet",
      `<div class="leaves-wallet">
        <div class="wallet-balance">${icon("Leaf", 23)}<strong>${leafCount(balance)}</strong></div>
        <p>Earn 5 Leaves for your first public comment on another poet’s poem. Send a gift from a poet’s profile.</p>
        ${error ? '<p class="wallet-error" role="alert">' + safe(error) + "</p>" : ""}
        ${["banner", "layout"]
          .map(
            (kind) => `<section class="wallet-shop" aria-label="Profile ${kind}s">
          <div class="wallet-shop-heading"><h3>${kind === "banner" ? "Profile banners" : "Profile layouts"}</h3>
          ${data[kind] !== "default" ? button("equipStyle:" + kind + ":default", kind === "banner" ? "Use default banner" : "Use classic layout", "link") : ""}</div>
          <div class="wallet-grid">${data.catalog
            .filter((item) => item.kind === kind)
            .map((item) => {
              const owned = data.owned.includes(item.id);
              const active = data[kind] === item.id;
              return `<article class="wallet-product">
              <div class="wallet-swatch" data-style="${safe(item.id)}" aria-hidden="true">${kind === "layout" ? "<i></i><i></i><i></i>" : ""}</div>
              <strong>${safe(item.name)}</strong>
              ${
                active
                  ? '<span class="wallet-active">Active</span>'
                  : owned
                    ? button("equipStyle:" + kind + ":" + item.id, "Apply", "outline")
                    : button(
                        "unlockStyle:" + item.id,
                        "Unlock · " + leafCount(item.price),
                        "outline",
                      )
              }
            </article>`;
            })
            .join("")}</div>
        </section>`,
          )
          .join("")}
        <section class="wallet-history"><h3>Recent gifts and unlocks</h3>
          ${
            data.history.length
              ? "<ul>" +
                data.history
                  .map(
                    (entry) =>
                      "<li><div><strong>" +
                      safe(entry.label) +
                      "</strong><small>" +
                      date.format(new Date(entry.createdAt)) +
                      "</small></div><span>" +
                      (entry.change > 0 ? "+" : "−") +
                      number.format(Math.abs(entry.change)) +
                      "</span></li>",
                  )
                  .join("") +
                "</ul>"
              : "<p>No gifts or unlocks yet.</p>"
          }
        </section>
        ${account()?.country ? button("publicProfile:" + account().id, "View my profile", "link") : ""}
      </div>`,
      "wallet-dialog",
    );
  }

  async function open(error = "") {
    if (!account()) return accountMenu();
    show("Leaves wallet", '<p role="status">Loading Leaves…</p>', "wallet-dialog");
    const heading = panel.querySelector("#heading");
    try {
      const data = await request(walletPath, { authenticated: true });
      setLeaves(data.leaves);
      if (panel.open && heading.isConnected) display(data, error);
    } catch (error) {
      if (panel.open && heading.isConnected)
        show("Leaves wallet", '<p role="alert">' + safe(error.message) + "</p>");
    }
  }

  async function gift(id) {
    if (!poetId.test(id)) return;
    if (!account()) return accountMenu();
    if (!account().country) return verifyCountry();
    if (account().id === id) return;
    show("Gift Leaves", '<p role="status">Loading gift form…</p>');
    const heading = panel.querySelector("#heading");
    try {
      const [recipient, latest] = await Promise.all([
        request("/profiles/" + id),
        request("/account", { authenticated: true }),
      ]);
      setLeaves(latest.leaves);
      if (!panel.open || !heading.isConnected) return;
      show(
        "Gift Leaves",
        `<form id="send-leaves" class="form" data-id="${safe(id)}">
        <p>Send a gift to <strong>${safe(recipient.name)}</strong>.</p>
        <small>Available · ${leafCount(latest.leaves)}</small>
        <label>Leaves to send<input name="amount" type="number" min="1" max="${latest.leaves}" step="1" required></label>
        <p class="wallet-error" role="alert" hidden></p>
        <div class="row">${button("close", "Cancel", "link")}
        <button type="submit" class="primary" ${latest.leaves ? "" : "disabled"}>Send gift</button></div>
      </form>`,
        "account-dialog",
      );
      panel.querySelector("input").focus();
    } catch (error) {
      if (panel.open && heading.isConnected)
        show("Gift Leaves", '<p role="alert">' + safe(error.message) + "</p>");
    }
  }

  function readId(key) {
    if (!requests.has(key)) requests.set(key, crypto.randomUUID());
    return requests.get(key);
  }

  async function send(form) {
    if (busy) return;
    const recipient = form.dataset.id;
    const amount = form.elements.amount.valueAsNumber;
    if (!Number.isSafeInteger(amount) || amount < 1) return;
    const signature = "gift:" + recipient + ":" + amount;
    const errorLabel = form.querySelector(".wallet-error");
    errorLabel.hidden = true;
    busy = true;
    for (const field of form.elements) field.disabled = true;
    try {
      const result = await request(walletPath + "/gifts", {
        method: "POST",
        body: { id: readId(signature), recipient, amount },
        authenticated: true,
      });
      requests.delete(signature);
      setLeaves(result.leaves);
      if (form.isConnected && panel.open) panel.close();
      toast("Sent " + leafCount(amount));
    } catch (error) {
      if (form.isConnected && panel.open) {
        errorLabel.textContent = error.message;
        errorLabel.hidden = false;
      } else toast(error.message);
    } finally {
      busy = false;
      for (const field of form.elements) field.disabled = false;
    }
  }

  async function apply(path, method, body, message) {
    if (!account()?.country) return account() ? verifyCountry() : accountMenu();
    if (busy) return;
    busy = true;
    const buttons = [...panel.querySelectorAll(".wallet-shop button")];
    for (const control of buttons) control.disabled = true;
    const heading = panel.querySelector("#heading");
    try {
      const result = await request(walletPath + path, { method, body, authenticated: true });
      setLeaves(result.leaves);
      if (panel.open && heading.isConnected) await open();
      toast(message);
      return true;
    } catch (error) {
      if (panel.open && heading.isConnected) await open(error.message);
      else toast(error.message);
      return false;
    } finally {
      busy = false;
      for (const control of buttons) control.disabled = false;
    }
  }

  const actions = {
    walletGift: gift,
    unlockStyle: async (item) => {
      const key = "unlock:" + item;
      if (await apply("/unlocks", "POST", { id: readId(key), item }, "Style unlocked and applied"))
        requests.delete(key);
    },
    equipStyle: (kind, item) => apply("/style", "PUT", { kind, item }, "Profile style applied"),
  };

  return { open, send, actions };
}
