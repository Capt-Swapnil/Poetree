// The existing /chat response contains all three conversation types.
export function conversationRows(data, activity = new Map()) {
  const rows = [
    ...(data.conversations || []).map((row) => ({
      ...row,
      kind: "direct",
      label: "Personal message",
    })),
    ...(data.groups || [])
      .filter((row) => row.joined)
      .map((row) => ({ ...row, id: "g." + row.id, kind: "group", label: "Group chat" })),
    ...(data.rooms || []).map((row) => ({
      ...row,
      kind: "room",
      label: row.official ? "Official room" : "Public room",
    })),
  ];
  return [
    ...new Map(rows.map((row) => [row.id, { ...row, ...activity.get(row.id) }])).values(),
  ].sort(
    (a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "") || a.name.localeCompare(b.name),
  );
}

export function filterConversations(rows, query, kind) {
  const term = query.trim().toLocaleLowerCase();
  return rows.filter(
    (row) =>
      (kind === "all" || row.kind === kind) &&
      (!term || (row.name + " " + row.label).toLocaleLowerCase().includes(term)),
  );
}
