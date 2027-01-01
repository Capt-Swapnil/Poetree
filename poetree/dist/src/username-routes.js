export const reservedUsernames = new Set(
  "admin administrator moderator official poetree system support help account api assets src policies index home explore classics poems posts profiles usernames messages chat rooms groups competitions leaderboard settings login signup logout feedback privacy terms robots favicon netlify".split(
    " ",
  ),
);
export function validUsername(value) {
  return (
    typeof value === "string" &&
    /^[a-z0-9][a-z0-9_]{1,22}[a-z0-9]$/.test(value) &&
    !reservedUsernames.has(value)
  );
}
export function usernameFromPath(path) {
  const match = /^\/([A-Za-z0-9_]+)\/?$/.exec(path);
  const value = match?.[1].toLowerCase();
  return validUsername(value) ? value : null;
}
export function profileIdFromPath(path) {
  return /^\/profiles\/([A-Za-z0-9_-]{1,128})\/?$/.exec(path)?.[1] || null;
}
export function profileReturnPath(path, hash = "") {
  if (/^\/settings\/?$/.test(path)) return "/settings";
  const id = profileIdFromPath(path);
  if (id) return "/profiles/" + id;
  const username = usernameFromPath(path);
  if (username) return "/" + username;
  return /^#poet-[A-Za-z0-9_-]{1,128}$/.test(hash) ? "/" + hash : "/";
}
