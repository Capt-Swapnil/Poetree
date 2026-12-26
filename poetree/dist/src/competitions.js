export function createCompetitions({
  request,
  button,
  safe,
  show,
  panel,
  toast,
  account,
  accountMenu,
  verifyCountry,
  setLeaves,
}) {
  let busy = false,
    creationId = "",
    current = null,
    entries = [],
    entryCursor = null,
    listCursor = null,
    summary = [];
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  const call = (path, body) => request(path, { method: "POST", authenticated: true, body });
  const balance = async () => {
    if (account()) {
      const data = await request("/account", { authenticated: true });
      Object.assign(account(), data);
      setLeaves(data.leaves);
    }
  };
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
  function cards() {
    return summary
      .map(
        (c) =>
          '<article class="competition-card"><h3>' +
          button("competition:" + c.id, safe(c.name)) +
          "</h3><p>" +
          safe(c.description.slice(0, 170)) +
          "</p><small>" +
          safe(c.state === "open" && new Date(c.deadline) < new Date() ? "Judging" : c.state) +
          " · " +
          c.prize +
          " Leaves · " +
          c.entryCount +
          " entries</small></article>",
      )
      .join("");
  }
  async function list(more = false) {
    if (!more) {
      summary = [];
      listCursor = null;
      show("Competitions", "<p>Loading…</p>", "competition-dialog");
    }
    const heading = panel.querySelector("#heading");
    try {
      const data = await request(
        "/competitions" +
          (more && listCursor ? "?" + new URLSearchParams({ cursor: listCursor }) : ""),
      );
      if (!heading.isConnected) return;
      summary = more ? [...summary, ...data.competitions] : data.competitions;
      listCursor = data.cursor;
      show(
        "Competitions",
        button("hostLiveCompetition", "Host a competition", "primary") +
          "<p>Free entries · Hosting fee 300 Leaves plus your prize pool.</p>" +
          (cards() || "<p>No competitions yet.</p>") +
          (listCursor ? button("moreCompetitions", "Load more", "outline") : ""),
        "competition-dialog",
      );
    } catch (error) {
      toast(error.message);
    }
  }
  function create() {
    if (!eligible()) return;
    creationId = crypto.randomUUID();
    const end = new Date(Date.now() + 7 * 86400000);
    end.setMinutes(end.getMinutes() - end.getTimezoneOffset());
    show(
      "Host a competition",
      '<form id="host-live-competition" class="form">' +
        '<label>Title<input name="name" maxlength="80" required></label>' +
        '<label>Theme and rules<textarea name="description" maxlength="1600" rows="3"></textarea></label>' +
        '<label>Deadline<input type="datetime-local" name="deadline" value="' +
        end.toISOString().slice(0, 16) +
        '" required></label>' +
        '<label>Prize pool in Leaves<input name="prize" type="number" min="1" max="1000000" step="1" required></label>' +
        "<p>Hosting costs 300 Leaves plus the prize pool. Prizes are reserved now. You can award one to three entrants and finalise results at any time, closing entries. Cancellation refunds the prize pool.</p>" +
        '<p class="competition-error" role="alert" hidden></p><button class="primary" type="submit">Pay and host</button></form>',
      "competition-dialog",
    );
  }
  async function perform(form, operation) {
    if (busy) return;
    busy = true;
    const fields = [...form.elements];
    fields.forEach((f) => (f.disabled = true));
    try {
      await operation();
    } catch (error) {
      if (form.isConnected) {
        const label = form.querySelector(".competition-error");
        label.hidden = false;
        label.textContent = error.message;
      } else toast(error.message);
    } finally {
      busy = false;
      fields.forEach((f) => (f.disabled = false));
    }
  }
  async function host(form) {
    const payload = {
      id: creationId,
      name: form.elements.name.value.trim(),
      description: form.elements.description.value.trim(),
      prize: form.elements.prize.valueAsNumber,
      deadline: new Date(form.elements.deadline.value).toISOString(),
    };
    return perform(form, async () => {
      const data = await call("/competitions", payload);
      await balance();
      await open(data.competition.id);
    });
  }
  async function open(id) {
    show("Competition", "<p>Loading competition…</p>", "competition-dialog");
    const heading = panel.querySelector("#heading");
    try {
      const data = await request("/competitions/" + id);
      if (!heading.isConnected) return;
      current = data.competition;
      entries = [];
      entryCursor = null;
      const c = current,
        own = account()?.id === c.hostId,
        active = c.state === "open",
        entryOpen = active && new Date(c.deadline) > new Date();
      show(
        c.name,
        '<div class="competition-info"><p>' +
          safe(c.description) +
          "</p><p>Hosted by " +
          button("publicProfile:" + c.hostId, safe(c.hostName), "link") +
          "</p>" +
          "<p><strong>" +
          c.prize +
          " Leaves</strong> prize pool · " +
          c.entryCount +
          " entries · " +
          safe(c.state) +
          "</p><p>Deadline · " +
          date.format(new Date(c.deadline)) +
          "</p>" +
          (entryOpen && !own
            ? button("enterLiveCompetition", "Submit a poem for free", "primary")
            : "") +
          (own && active
            ? '<div class="profile-controls">' +
              button("judgeLiveCompetition", "Award winners", "primary") +
              button("confirmCancelCompetition", "Cancel competition", "outline") +
              "</div>"
            : "") +
          (c.winners
            ? "<h3>Winners</h3>" +
              c.winners
                .map(
                  (w) =>
                    "<p>" +
                    button("publicProfile:" + w.authorId, "View winning poet", "link") +
                    " · " +
                    w.amount +
                    " Leaves</p>",
                )
                .join("")
            : "") +
          '</div><h3>Submitted poems</h3><div class="competition-entries"></div><div class="competition-more"></div>',
        "competition-dialog",
      );
      await loadEntries();
    } catch (error) {
      toast(error.message);
    }
  }
  async function loadEntries(more = false) {
    if (!current) return;
    const id = current.id,
      listNode = panel.querySelector(".competition-entries");
    if (!listNode) return;
    try {
      const data = await request(
        "/competitions/" +
          id +
          "/entries" +
          (more && entryCursor ? "?" + new URLSearchParams({ cursor: entryCursor }) : ""),
      );
      if (!listNode.isConnected) return;
      entries = more ? [...entries, ...data.entries] : data.entries;
      entryCursor = data.cursor;
      listNode.innerHTML =
        entries
          .map((entry, index) =>
            button(
              "competitionEntry:" + index,
              safe(entry.title) + " · " + safe(entry.authorName),
              "list",
            ),
          )
          .join("") || "<p>No entries yet.</p>";
      panel.querySelector(".competition-more").innerHTML = entryCursor
        ? button("moreCompetitionEntries", "Load more entries", "outline")
        : "";
    } catch (error) {
      toast(error.message);
    }
  }
  async function enter() {
    if (!eligible() || !current) return;
    const id = current.id;
    show("Submit a poem", "<p>Loading your poems…</p>", "competition-dialog");
    try {
      const profile = await request("/profiles/" + account().id);
      show(
        "Submit a poem",
        '<form id="enter-live-competition" data-id="' +
          id +
          '" class="form">' +
          "<p>Choose a published poem. One free entry per poet. Your submission keeps this version of the poem.</p>" +
          '<label>Poem<select name="poem" required><option value="">Choose a poem</option>' +
          (profile.poems || [])
            .map((p) => '<option value="' + p.id + '">' + safe(p.title) + "</option>")
            .join("") +
          "</select></label>" +
          '<label>Or paste a link to one of your poems<input name="link" type="url" placeholder="https://…/#poem-…"></label>' +
          '<p class="competition-error" role="alert" hidden></p><button type="submit" class="primary">Submit for free</button></form>',
        "competition-dialog",
      );
      const select = panel.querySelector("select"),
        link = panel.querySelector("[name=link]");
      link.addEventListener("input", () => (select.required = !link.value));
    } catch (error) {
      toast(error.message);
    }
  }
  function submit(form) {
    let poemId = form.elements.poem.value;
    if (form.elements.link.value) {
      try {
        poemId = new URL(form.elements.link.value).hash.replace("#poem-", "");
      } catch {
        toast("Enter a poem link.");
        return;
      }
    }
    return perform(form, async () => {
      await call("/competitions/" + form.dataset.id + "/entries", { poemId });
      toast("Entry submitted");
      await open(form.dataset.id);
    });
  }
  async function judge() {
    if (!current) return;
    if (!entries.length) await loadEntries();
    if (!entries.length) return toast("Load submitted entries before awarding.");
    const options =
      '<option value="">Choose entry</option>' +
      entries
        .map(
          (e) =>
            '<option value="' +
            e.authorId +
            '">' +
            safe(e.title) +
            " · " +
            safe(e.authorName) +
            "</option>",
        )
        .join("");
    show(
      "Award winners",
      '<form id="award-live-competition" data-id="' +
        current.id +
        '" class="form"><p>Distribute the full ' +
        current.prize +
        " Leaves among one to three entrants. Finalising closes entries and pays the winners.</p>" +
        [1, 2, 3]
          .map(
            (n) =>
              '<div class="competition-award-row"><label>Winner ' +
              n +
              '<select name="winner' +
              n +
              '" ' +
              (n === 1 ? "required" : "") +
              ">" +
              options +
              '</select></label><label>Leaves<input name="amount' +
              n +
              '" type="number" min="1" step="1" ' +
              (n === 1 ? "required" : "") +
              "></label></div>",
          )
          .join("") +
        '<p class="competition-error" role="alert" hidden></p><button class="primary" type="submit">Finalise and award Leaves</button></form>',
      "competition-dialog",
    );
  }
  function award(form) {
    const winners = [1, 2, 3]
      .filter((n) => form.elements["winner" + n].value)
      .map((n) => ({
        authorId: form.elements["winner" + n].value,
        amount: form.elements["amount" + n].valueAsNumber,
      }));
    return perform(form, async () => {
      await call("/competitions/" + form.dataset.id + "/awards", { winners });
      toast("Winners awarded");
      await open(form.dataset.id);
    });
  }
  async function cancel() {
    if (busy || !current) return;
    busy = true;
    try {
      await call("/competitions/" + current.id + "/cancel", {});
      await balance();
      await open(current.id);
    } catch (error) {
      toast(error.message);
    } finally {
      busy = false;
    }
  }
  return {
    host,
    submit,
    award,
    actions: {
      competition: open,
      liveCompetitions: () => list(),
      moreCompetitions: () => list(true),
      hostLiveCompetition: create,
      enterLiveCompetition: enter,
      judgeLiveCompetition: judge,
      moreCompetitionEntries: () => loadEntries(true),
      competitionEntry: (index) => {
        const entry = entries[Number(index)];
        if (entry)
          show(
            entry.title,
            "<p>" +
              safe(entry.authorName) +
              '</p><p class="poem-verse" dir="auto">' +
              safe(entry.body) +
              "</p>" +
              button("competition:" + current.id, "Back to competition", "outline"),
            "reader",
          );
      },
      confirmCancelCompetition: () =>
        show(
          "Cancel competition?",
          "<p>The " +
            current.prize +
            " Leaves prize pool will return to your wallet. The 300 Leaves hosting fee is retained.</p>" +
            button("cancelLiveCompetition", "Cancel and refund prize pool", "primary"),
          "competition-dialog",
        ),
      cancelLiveCompetition: cancel,
    },
  };
}
