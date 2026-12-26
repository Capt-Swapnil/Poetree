export function createChat({
  request,
  button,
  safe,
  show,
  panel,
  account,
  accountMenu,
  verifyCountry,
  toast,
}) {
  let current = "",
    generation = 0,
    timer,
    sending = false,
    draft = null,
    photo = "",
    uploaded = "",
    cursor = null;
  let groupBusy = false;
  let creationId = "";
  const stop = () => {
    clearTimeout(timer);
    generation++;
    current = "";
  };
  panel.addEventListener("close", stop);
  function eligible() {
    if (!account()) {
      accountMenu();
      return false;
    }
    if (!account().country) {
      verifyCountry();
      return false;
    }
    return true;
  }
  async function index(rooms = false) {
    stop();
    if (!eligible()) return;
    show(rooms ? "Chat rooms" : "Messages", "<p>Loading…</p>", "chat");
    const heading = panel.querySelector("#heading");
    try {
      const data = await request("/chat", { authenticated: true });
      if (!heading.isConnected || !panel.open) return;
      show(
        rooms ? "Chat rooms" : "Messages",
        (rooms
          ? ""
          : button("newLiveGroup", "Create group", "primary") +
            (data.groups || [])
              .map((group) =>
                group.joined
                  ? button("liveThread:g." + group.id, safe(group.name) + " · Group", "list")
                  : '<div class="group-invitation"><strong>' +
                    safe(group.name) +
                    '</strong><div class="profile-controls">' +
                    button("acceptGroup:" + group.id, "Accept invitation", "outline") +
                    button("declineGroup:" + group.id, "Decline", "link") +
                    "</div></div>",
              )
              .join("")) +
          ((rooms ? data.rooms : data.conversations)
            .map((row) => button("liveThread:" + row.id, safe(row.name), "list"))
            .join("") || (rooms ? "" : "<p>Open a poet’s profile to start a conversation.</p>")),
        "chat",
      );
    } catch (error) {
      if (heading.isConnected) show("Messages", "<p>" + safe(error.message) + "</p>");
    }
  }
  const dm = (id) => {
    if (eligible() && id !== account().id) return open("d." + [account().id, id].sort().join("."));
  };
  async function open(thread) {
    stop();
    if (!eligible()) return;
    current = thread;
    photo = "";
    uploaded = "";
    draft = null;
    cursor = null;
    show(
      "Conversation",
      '<div class="chatinfo">' +
        button(thread.startsWith("r.") ? "liveRooms" : "liveInbox", "All conversations", "link") +
        '<span class="chat-peer"></span></div>' +
        '<div id="live-history" aria-live="polite"></div><div class="chat-older"></div>' +
        '<form id="live-message" class="form"><div id="chat-image-preview"></div>' +
        '<label>Attach image<input id="chat-image-file" type="file" accept="image/jpeg,image/png,image/webp"></label>' +
        '<label>Message<textarea name="body" maxlength="2000" rows="2" placeholder="Write a message…" dir="auto"></textarea></label>' +
        '<p class="chat-error" role="alert" hidden></p><button class="primary" type="submit">Send</button></form>',
      "chat live-chat",
    );
    await refresh(generation);
  }
  function markup(m) {
    return (
      '<article class="live-bubble ' +
      (m.authorId === account()?.id ? "own" : "") +
      '" data-message-id="' +
      m.id +
      '"><header>' +
      button("publicProfile:" + m.authorId, safe(m.authorName), "poem-author") +
      "</header>" +
      (m.body ? '<p dir="auto">' + safe(m.body) + "</p>" : "") +
      (m.image ? button("viewChatImage:" + m.image, "View image", "outline") : "") +
      "</article>"
    );
  }
  async function refresh(ticket, older = false) {
    const thread = current,
      list = panel.querySelector("#live-history");
    if (!thread || !list || !panel.open || ticket !== generation) return;
    try {
      const data = await request(
        "/chat/" + thread + (older && cursor ? "?" + new URLSearchParams({ cursor }) : ""),
        { authenticated: true },
      );
      if (ticket !== generation || !list.isConnected) return;
      panel.querySelector("#heading").textContent = data.title;
      panel.querySelector(".chat-peer").innerHTML = data.poet
        ? button("publicProfile:" + data.poet, "Profile and controls", "link")
        : data.group
          ? button("manageGroup:" + data.group, "Group info", "link")
          : "Official room";
      if (!older) {
        const newest = new Set(data.messages.map((m) => m.id));
        if (list.children.length <= 30)
          for (const node of list.querySelectorAll("[data-message-id]"))
            if (!newest.has(node.dataset.messageId)) node.remove();
      }
      for (const m of older ? [...data.messages].reverse() : data.messages) {
        if (!list.querySelector('[data-message-id="' + m.id + '"]'))
          list.insertAdjacentHTML(older ? "afterbegin" : "beforeend", markup(m));
      }
      if (!list.children.length) list.textContent = "Start the conversation.";
      else if (list.firstChild?.nodeType === 3) list.firstChild.remove();
      if (older || !cursor) cursor = data.cursor;
      panel.querySelector(".chat-older").innerHTML = cursor
        ? button("olderChat", "Load earlier messages", "outline")
        : "";
      panel.querySelector(".chat-error").hidden = true;
    } catch (error) {
      if (ticket !== generation || !list.isConnected) return;
      const label = panel.querySelector(".chat-error");
      label.hidden = false;
      label.textContent = error.message;
      if (error.message.includes("unavailable")) {
        list.replaceChildren();
        return;
      }
    } finally {
      if (
        ticket === generation &&
        current &&
        list.isConnected &&
        panel.open &&
        !older &&
        !document.hidden
      )
        timer = setTimeout(() => refresh(ticket), 5000);
    }
  }
  document.addEventListener("visibilitychange", () => {
    clearTimeout(timer);
    if (!document.hidden && current) void refresh(generation);
  });
  async function pick(file) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10000000)
      return toast("Choose an image under 10 MB.");
    const ticket = generation;
    try {
      const bitmap = await createImageBitmap(file),
        canvas = document.createElement("canvas"),
        scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const image = canvas.toDataURL("image/jpeg", 0.75);
      if (image.length > 600000) throw Error("Choose a smaller image.");
      if (ticket !== generation) return;
      photo = image;
      uploaded = "";
      draft = null;
      panel.querySelector("#chat-image-preview").innerHTML =
        '<img alt="Selected attachment" src="' +
        image +
        '">' +
        button("removeChatImage", "Remove image", "link");
    } catch (error) {
      toast(error.message);
    }
  }
  async function send(form) {
    if (sending || !current) return;
    const body = form.elements.body.value.trim(),
      thread = current,
      ticket = generation;
    if (!body && !photo) return;
    sending = true;
    for (const field of form.elements) field.disabled = true;
    const label = form.querySelector(".chat-error");
    label.hidden = true;
    try {
      if (photo && !uploaded)
        uploaded = (
          await request("/chat/" + thread + "/images", {
            method: "POST",
            body: { photo },
            authenticated: true,
          })
        ).image;
      if (!draft || draft.body !== body || draft.image !== (uploaded || null))
        draft = {
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          body,
          image: uploaded || null,
        };
      await request("/chat/" + thread, { method: "POST", body: draft, authenticated: true });
      if (ticket !== generation) return;
      draft = null;
      photo = "";
      uploaded = "";
      form.reset();
      panel.querySelector("#chat-image-preview").replaceChildren();
      clearTimeout(timer);
      await refresh(ticket);
    } catch (error) {
      if (form.isConnected) {
        label.hidden = false;
        label.textContent = error.message;
      }
    } finally {
      sending = false;
      for (const field of form.elements) field.disabled = false;
    }
  }
  async function viewImage(id) {
    const ticket = generation;
    if (!current) return;
    try {
      const result = await request("/chat/" + current + "/images/" + id, { authenticated: true });
      if (ticket !== generation) return;
      const target = panel.querySelector('[data-a="viewChatImage:' + id + '"]'),
        url = new URL(result.url);
      if (!target) return;
      if (url.protocol !== "https:" || !url.hostname.endsWith(".amazonaws.com"))
        throw Error("Image unavailable.");
      const image = document.createElement("img");
      image.alt = "Shared image";
      image.src = result.url;
      target.replaceWith(image);
    } catch (error) {
      toast(error.message);
    }
  }
  function createGroup() {
    stop();
    if (!eligible()) return;
    creationId = crypto.randomUUID();
    show(
      "Create group",
      '<form id="create-live-group" class="form"><label>Group name<input name="name" required maxlength="60"></label><p>Invite poets from their profiles. They can accept or decline.</p><p class="chat-error" role="alert" hidden></p><button class="primary" type="submit">Create group</button></form>',
      "chat",
    );
  }

  async function create(form) {
    if (groupBusy) return;
    groupBusy = true;
    const submit = form.querySelector("button");
    submit.disabled = true;
    try {
      const result = await request("/groups", {
        method: "POST",
        authenticated: true,
        body: { id: creationId, name: form.elements.name.value.trim() },
      });
      if (form.isConnected) await open("g." + result.id);
    } catch (error) {
      if (form.isConnected) {
        const label = form.querySelector(".chat-error");
        label.hidden = false;
        label.textContent = error.message;
      }
    } finally {
      groupBusy = false;
      submit.disabled = false;
    }
  }

  async function updateGroup(id, action, poet) {
    if (groupBusy) return;
    groupBusy = true;
    try {
      await request("/groups/" + id, {
        method: "PUT",
        authenticated: true,
        body: { action, poet },
      });
      if (action === "accept") await open("g." + id);
      else if (action === "invite") {
        toast("Invitation sent");
        await index();
      } else await index();
    } catch (error) {
      toast(error.message);
    } finally {
      groupBusy = false;
    }
  }

  async function invite(poet) {
    stop();
    if (!eligible()) return;
    show("Invite to group", "<p>Loading groups…</p>", "chat");
    const heading = panel.querySelector("#heading");
    try {
      const data = await request("/chat", { authenticated: true });
      if (!heading.isConnected) return;
      const owned = (data.groups || []).filter(
        (group) => group.joined && group.owner === account().id,
      );
      show(
        "Invite to group",
        owned
          .map((group) =>
            button("inviteLiveGroup:" + group.id + ":" + poet, safe(group.name), "list"),
          )
          .join("") || "<p>Create a group in Messages, then return here to invite this poet.</p>",
        "chat",
      );
    } catch (error) {
      toast(error.message);
    }
  }

  async function manage(id) {
    stop();
    if (!eligible()) return;
    show("Group info", "<p>Loading…</p>", "chat");
    const heading = panel.querySelector("#heading");
    try {
      const data = await request("/groups/" + id, { authenticated: true });
      if (!heading.isConnected) return;
      const profiles = await Promise.all(
        data.members.map(async (member) => {
          try {
            return { id: member, ...(await request("/profiles/" + member)) };
          } catch {
            return { id: member, name: "Poetree member" };
          }
        }),
      );
      if (!heading.isConnected) return;
      show(
        data.name,
        "<h3>Members</h3>" +
          profiles
            .map((p) =>
              button(
                "publicProfile:" + p.id,
                safe(p.name) + (p.id === data.owner ? " · Owner" : ""),
                "list",
              ),
            )
            .join("") +
          (data.owner === account().id
            ? "<p>Invite poets using “Invite to group” on their profiles.</p>"
            : "") +
          button("leaveLiveGroup:" + id, "Leave group", "outline"),
        "chat",
      );
    } catch (error) {
      toast(error.message);
    }
  }

  return {
    create,
    index,
    dm,
    send,
    pick,
    open,
    actions: {
      newLiveGroup: createGroup,
      inviteToGroup: invite,
      inviteLiveGroup: (id, poet) => updateGroup(id, "invite", poet),
      acceptGroup: (id) => updateGroup(id, "accept"),
      declineGroup: (id) => updateGroup(id, "decline"),
      leaveLiveGroup: (id) => updateGroup(id, "leave"),
      manageGroup: manage,
      liveInbox: () => index(),
      liveRooms: () => index(true),
      liveDm: dm,
      liveThread: open,
      olderChat: () => refresh(generation, true),
      viewChatImage: viewImage,
      removeChatImage: () => {
        photo = "";
        uploaded = "";
        draft = null;
        panel.querySelector("#chat-image-preview").replaceChildren();
        panel.querySelector("#chat-image-file").value = "";
      },
    },
  };
}
