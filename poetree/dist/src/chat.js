import { conversationRows, filterConversations } from "./chat-list.js";

export function createChat({
  request,
  button,
  safe,
  show,
  panel,
  account,
  accountMenu,
  verifyCountry,
  policyGate = () => true,
  toast,
  icon,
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
  let imagesEnabled = true;
  let canSend = false;
  let creationId = "";
  let directory = null,
    owner = "",
    filter = "all",
    search = "";
  const drafts = new Map(),
    activity = new Map();
  function capture() {
    const form = panel.querySelector("#live-message");
    if (current && form?.dataset.thread === current)
      drafts.set(current, { body: form.elements.body.value, photo, uploaded, draft });
  }
  const stop = () => {
    capture();
    clearTimeout(timer);
    generation++;
    current = "";
  };
  panel.addEventListener("close", stop);
  panel.addEventListener("input", (event) => {
    if (event.target.id === "conversation-search") {
      search = event.target.value;
      sidebar();
    }
    if (event.target.form?.id === "live-message") capture();
  });
  function eligible() {
    if (owner !== (account()?.id || "")) {
      owner = account()?.id || "";
      directory = null;
      drafts.clear();
      activity.clear();
      filter = "all";
      search = "";
    }
    if (!account()) {
      accountMenu();
      return false;
    }
    if (!account().country) {
      verifyCountry();
      return false;
    }
    return policyGate();
  }
  function sidebar() {
    const all = conversationRows(directory, activity);
    const rows = filterConversations(all, search, filter);
    const list = panel.querySelector(".conversation-list");
    if (!list) return;
    list.innerHTML =
      rows
        .map(
          (row) =>
            '<button type="button" class="conversation-row' +
            (row.id === current ? " selected" : "") +
            '" data-a="liveThread:' +
            safe(row.id) +
            '" aria-pressed="' +
            (row.id === current) +
            '">' +
            '<span class="conversation-avatar" aria-hidden="true">' +
            (row.kind === "direct"
              ? "P"
              : icon(row.kind === "group" ? "Users" : "MessagesSquare", 21)) +
            "</span>" +
            '<span class="conversation-summary"><span class="conversation-name">' +
            safe(row.name) +
            '</span><span class="conversation-type">' +
            safe(row.label) +
            "</span>" +
            (row.id === current && row.preview
              ? '<span class="conversation-preview">' + safe(row.preview) + "</span>"
              : "") +
            "</span>" +
            (row.updatedAt
              ? '<time datetime="' +
                safe(row.updatedAt) +
                '">' +
                safe(
                  new Date(row.updatedAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                ) +
                "</time>"
              : "") +
            "</button>",
        )
        .join("") ||
      '<p class="conversation-empty">No matching conversations. Start a personal message from a poet’s profile.</p>';
    for (const control of panel.querySelectorAll('[data-a^="chatFilter:"]'))
      control.setAttribute("aria-pressed", String(control.dataset.a === "chatFilter:" + filter));
  }
  function shell() {
    const invitations = (directory.groups || []).filter((group) => !group.joined);
    return (
      '<div class="conversation-workspace"><section class="conversation-stage" aria-label="Selected conversation"><div class="conversation-welcome"><h3>A place to connect</h3><p>Choose a room, a group or a personal conversation.</p></div></section>' +
      '<aside class="conversation-sidebar" aria-label="Conversations"><div class="conversation-tools"><label>Find a conversation<input id="conversation-search" type="search" value="' +
      safe(search) +
      '" placeholder="Search conversations"></label><div class="conversation-filters" role="group" aria-label="Conversation type">' +
      [
        ["all", "All"],
        ["room", "Rooms"],
        ["group", "Groups"],
        ["direct", "Personal"],
      ]
        .map(([key, name]) => button("chatFilter:" + key, name, "outline"))
        .join("") +
      '</div><div class="conversation-create">' +
      button("refreshChatList", "Refresh", "link") +
      button("newLiveGroup", icon("Plus", 15) + "New group", "link") +
      button(
        directory.membership?.active ? "newPublicRoom" : "liveMembership",
        directory.membership?.active ? "New room" : "Premium rooms",
        "link",
      ) +
      "</div></div>" +
      '<div class="conversation-list" aria-label="Conversation list"></div>' +
      (invitations.length
        ? '<section class="conversation-invites"><h3>Group invitations</h3>' +
          invitations
            .map(
              (group) =>
                "<article><strong>" +
                safe(group.name) +
                "</strong><div>" +
                button("acceptGroup:" + group.id, "Join", "outline") +
                button("declineGroup:" + group.id, "Decline", "link") +
                "</div></article>",
            )
            .join("") +
          "</section>"
        : "") +
      (directory.roomCursor
        ? button("morePublicRooms:" + directory.roomCursor, "More public rooms", "outline")
        : "") +
      "</aside></div>"
    );
  }
  async function index(rooms = false, roomCursor = "", preferred = "", listOnly = false) {
    if (sending) return toast("Wait for this message to finish sending.");
    const previous = preferred || current;
    stop();
    if (!eligible()) return;
    show(
      "Conversations",
      '<p class="conversation-loading" role="status">Loading your conversations…</p>',
      "chat conversation-drawer",
    );
    const heading = panel.querySelector("#heading");
    try {
      const data = await request(
        "/chat" + (roomCursor ? "?" + new URLSearchParams({ roomCursor }) : ""),
        { authenticated: true },
      );
      if (!heading.isConnected || !panel.open) return;
      directory = {
        ...data,
        rooms: roomCursor
          ? [
              ...new Map(
                [...(directory?.rooms || []), ...data.rooms].map((row) => [row.id, row]),
              ).values(),
            ]
          : data.rooms,
      };
      show("Conversations", shell(), "chat conversation-drawer");
      sidebar();
      const rows = conversationRows(directory, activity);
      const first =
        previous ||
        (rooms
          ? rows.find((row) => row.kind === "room")?.id
          : rows.find((row) => row.kind === "direct")?.id) ||
        rows[0]?.id;
      if (!listOnly && first && (previous || matchMedia("(min-width: 780px)").matches))
        await open(first);
    } catch (error) {
      if (heading.isConnected)
        show(
          "Conversations",
          '<p role="alert">' +
            safe(error.message) +
            "</p>" +
            button("liveRooms", "Try again", "outline"),
          "chat conversation-drawer",
        );
    }
  }
  const dm = (id) => {
    if (eligible() && id !== account().id) return open("d." + [account().id, id].sort().join("."));
  };
  async function open(thread) {
    if (sending) return toast("Wait for this message to finish sending.");
    if (!eligible()) return;
    if (!directory || !panel.querySelector(".conversation-workspace") || !panel.open)
      return index(/^[rp]\./.test(thread), "", thread);
    stop();
    if (!eligible()) return;
    current = thread;
    canSend = false;
    imagesEnabled = true;
    const saved = drafts.get(thread);
    photo = saved?.photo || "";
    uploaded = saved?.uploaded || "";
    draft = saved?.draft || null;
    cursor = null;
    panel.classList.add("has-thread");
    panel.querySelector(".conversation-stage").innerHTML =
      '<header class="conversation-heading">' +
      button("chatList", icon("ArrowLeft", 20), "tool conversation-back", "All conversations") +
      '<div><h3 class="conversation-title">Loading conversation…</h3><span class="chat-peer"></span></div></header><div class="conversation-messages"><div class="chat-older"></div><div id="live-history" aria-live="polite"></div></div>' +
      '<form id="live-message" class="conversation-composer" data-thread="' +
      safe(thread) +
      '"><div id="chat-image-preview">' +
      (photo
        ? '<img alt="Selected attachment" src="' +
          photo +
          '">' +
          button("removeChatImage", "Remove image", "link")
        : "") +
      '</div><label class="conversation-attach" title="Attach image">' +
      icon("ImagePlus", 21) +
      '<span class="visually-hidden">Attach image</span><input id="chat-image-file" type="file" accept="image/jpeg,image/png,image/webp"></label>' +
      '<label class="conversation-message-label"><span class="visually-hidden">Message</span><textarea name="body" maxlength="2000" rows="2" placeholder="Write a message…" dir="auto">' +
      safe(saved?.body || "") +
      "</textarea></label>" +
      '<button class="primary conversation-send" type="submit" aria-label="Send message">' +
      icon("Send", 21) +
      '</button><p class="chat-error" role="alert" hidden></p></form>';
    for (const field of panel.querySelector("#live-message").elements) field.disabled = true;
    sidebar();
    await refresh(generation);
  }
  function markup(m) {
    return (
      '<article class="live-bubble ' +
      (m.authorId === account()?.id ? "own" : "") +
      '" data-message-id="' +
      m.id +
      '"><span class="conversation-message-avatar" aria-hidden="true">P</span><div class="conversation-message-content"><header>' +
      button("publicProfile:" + m.authorId, safe(m.authorName), "poem-author") +
      '<time datetime="' +
      safe(m.createdAt) +
      '">' +
      safe(new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })) +
      "</time></header>" +
      (m.body ? '<p dir="auto">' + safe(m.body) + "</p>" : "") +
      (m.image
        ? imagesEnabled
          ? button("viewChatImage:" + m.image, "View image", "outline")
          : "<p>Private images are turned off.</p>"
        : "") +
      '</div><details class="conversation-message-menu"><summary aria-label="Message options">⋮</summary>' +
      button(
        "reportContent:" +
          encodeURIComponent(
            JSON.stringify({ kind: "message", target: { thread: current, entry: m.entry } }),
          ),
        "Report message",
        "link",
      ) +
      "</details></article>"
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
      const scroll = panel.querySelector(".conversation-messages"),
        oldHeight = scroll.scrollHeight,
        nearEnd = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 100;
      if (imagesEnabled !== (data.privateImagesAllowed !== false)) {
        imagesEnabled = data.privateImagesAllowed !== false;
        list.replaceChildren();
      }
      const composer = panel.querySelector("#live-message");
      canSend = data.canSend !== false;
      for (const field of composer.elements) field.disabled = sending || data.canSend === false;
      composer.querySelector("#chat-image-file").disabled =
        sending || data.canSend === false || !imagesEnabled;
      panel.querySelector(".conversation-title").textContent = data.title;
      if (data.poet && !directory.conversations.some((row) => row.id === thread))
        directory.conversations.push({ id: thread, name: data.title, poet: data.poet });
      const last = data.messages.at(-1);
      if (!older)
        activity.set(thread, {
          name: data.title,
          updatedAt: last?.createdAt || "",
          preview: last
            ? (last.authorId === account()?.id ? "You: " : last.authorName + ": ") +
              (last.body || "Image")
            : "",
        });
      sidebar();
      panel.querySelector(".chat-peer").innerHTML = data.poet
        ? button("publicProfile:" + data.poet, "Profile and controls", "link")
        : data.group
          ? button("manageGroup:" + data.group, "Group info", "link")
          : data.room
            ? button("managePublicRoom:" + data.room, "Room info", "link")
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
      if (older) scroll.scrollTop += scroll.scrollHeight - oldHeight;
      else if (nearEnd) scroll.scrollTop = scroll.scrollHeight;
      panel.querySelector(".chat-older").innerHTML = cursor
        ? button("olderChat", "Load earlier messages", "outline")
        : "";
      const deliveryError = panel.querySelector(".chat-error");
      deliveryError.hidden = data.canSend !== false;
      if (data.canSend === false)
        deliveryError.textContent =
          "This poet is not accepting new private conversations from you.";
    } catch (error) {
      if (ticket !== generation || !list.isConnected) return;
      const label = panel.querySelector(".chat-error");
      label.hidden = false;
      label.textContent = error.message;
      if (error.message.includes("unavailable")) {
        list.replaceChildren();
        activity.delete(thread);
        sidebar();
        for (const field of panel.querySelector("#live-message").elements) field.disabled = true;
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
      ) {
        clearTimeout(timer);
        timer = setTimeout(() => refresh(ticket), 5000);
      }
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
      capture();
    } catch (error) {
      toast(error.message);
    }
  }
  async function send(form) {
    if (sending || !current || !canSend) return;
    const body = form.elements.body.value.trim(),
      thread = current,
      ticket = generation,
      sender = account()?.id;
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
      if (account()?.id !== sender)
        throw Error("Your account changed. Reopen the conversation before sending.");
      if (!draft || draft.body !== body || draft.image !== (uploaded || null))
        draft = {
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          body,
          image: uploaded || null,
        };
      await request("/chat/" + thread, { method: "POST", body: draft, authenticated: true });
      drafts.delete(thread);
      if (ticket !== generation) return;
      draft = null;
      photo = "";
      uploaded = "";
      form.reset();
      form.elements.body.value = "";
      panel.querySelector("#chat-image-preview").replaceChildren();
      clearTimeout(timer);
      await refresh(ticket);
    } catch (error) {
      if (form.isConnected) {
        label.hidden = false;
        label.textContent = error.message;
      } else toast(error.message);
    } finally {
      sending = false;
      for (const field of form.elements) field.disabled = !canSend;
      form.querySelector("#chat-image-file").disabled = !canSend || !imagesEnabled;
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

  async function premium() {
    stop();
    if (!eligible()) return;
    show("Poetree Premium", "<p>Loading membership…</p>", "chat");
    const heading = panel.querySelector("#heading");
    try {
      const data = await request("/account/membership", { authenticated: true });
      if (!heading.isConnected) return;
      show(
        "Poetree Premium",
        '<p class="eyebrow">Your space for shared words</p>' +
          "<h3>" +
          (data.active ? "Premium is active" : "Host your own public chat room") +
          "</h3>" +
          "<p>Premium members can host up to " +
          data.roomLimit +
          " public rooms. All verified poets can join, chat and share images.</p>" +
          (data.expiresAt
            ? "<p>" +
              (data.active ? "Access until " : "Membership ended ") +
              safe(new Date(data.expiresAt).toLocaleString()) +
              ".</p>"
            : "") +
          "<p>Your open rooms: " +
          data.roomCount +
          " of " +
          data.roomLimit +
          ".</p>" +
          (data.active
            ? button("newPublicRoom", "Create public room", "primary")
            : "<p>Paid subscriptions are not available yet.</p>") +
          "<p>Rooms you have created stay open after membership ends. You can close them at any time.</p>" +
          button("liveRooms", "Browse chat rooms", "outline"),
        "chat",
      );
    } catch (error) {
      if (heading.isConnected) show("Poetree Premium", "<p>" + safe(error.message) + "</p>");
    }
  }

  function createRoom() {
    stop();
    if (!eligible()) return;
    creationId = crypto.randomUUID();
    show(
      "Create public room",
      '<form id="create-public-room" class="form"><label>Room name<input name="name" required maxlength="60" placeholder="A place for shared words"></label><p>This room will appear in Chat rooms. All verified poets can join and share messages and images.</p><p class="chat-error" role="alert" hidden></p><button class="primary" type="submit">Create room</button></form>',
      "chat",
    );
  }

  async function publishRoom(form) {
    if (groupBusy) return;
    groupBusy = true;
    const submit = form.querySelector("button");
    submit.disabled = true;
    try {
      const result = await request("/rooms", {
        method: "POST",
        authenticated: true,
        body: { id: creationId, name: form.elements.name.value.trim() },
      });
      if (form.isConnected) await open("p." + result.id);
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

  async function roomInfo(id) {
    stop();
    if (!eligible()) return;
    show("Public room", "<p>Loading…</p>", "chat");
    const heading = panel.querySelector("#heading");
    try {
      const data = await request("/rooms/" + id, { authenticated: true });
      if (!heading.isConnected) return;
      show(
        data.name,
        "<p>" +
          (data.active ? "Public room · Open to verified poets" : "This room is closed") +
          "</p>" +
          button("publicProfile:" + data.owner, "Host profile and controls", "outline") +
          (data.active ? button("liveThread:p." + id, "Return to room", "outline") : "") +
          (data.active && data.owner === account().id
            ? "<p>Closing removes this room from the directory and prevents further access to its messages and images. This cannot be undone.</p>" +
              button("confirmClosePublicRoom:" + id, "Close room…", "outline")
            : "") +
          button("liveRooms", "All chat rooms", "link"),
        "chat",
      );
    } catch (error) {
      if (heading.isConnected) show("Public room", "<p>" + safe(error.message) + "</p>");
    }
  }

  function confirmCloseRoom(id) {
    show(
      "Close this room?",
      "<p>The room will disappear from Chat rooms. Its messages and images will become unavailable to everyone.</p>" +
        button("closePublicRoom:" + id, "Close room", "primary") +
        button("managePublicRoom:" + id, "Keep room open", "outline"),
      "chat",
    );
  }

  async function closeRoom(id) {
    if (groupBusy) return;
    groupBusy = true;
    try {
      await request("/rooms/" + id, {
        method: "PUT",
        authenticated: true,
        body: { action: "close" },
      });
      await index(true);
    } catch (error) {
      toast(error.message);
    } finally {
      groupBusy = false;
    }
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
      if (action === "accept") await index(false, "", "g." + id);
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
    stop,
    publishRoom,
    create,
    index,
    dm,
    send,
    pick,
    open,
    actions: {
      chatFilter: (kind) => {
        if (["all", "room", "group", "direct"].includes(kind)) {
          filter = kind;
          sidebar();
        }
      },
      chatList: () => panel.classList.remove("has-thread"),
      refreshChatList: () => index(false, "", "", !matchMedia("(min-width: 780px)").matches),
      liveMembership: premium,
      newPublicRoom: createRoom,
      managePublicRoom: roomInfo,
      confirmClosePublicRoom: confirmCloseRoom,
      closePublicRoom: closeRoom,
      morePublicRooms: (cursor) => index(true, cursor),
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
        capture();
      },
    },
  };
}
