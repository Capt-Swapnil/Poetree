const { setTimeout: pause } = require("node:timers/promises");

async function waitForPrivateAccess({
  home,
  token,
  accessMode = "sites",
  fetchImpl = fetch,
  sleep = pause,
  now = Date.now,
  timeoutMs = 60000,
  intervalMs = 5000,
  onRetry = () => {},
}) {
  if (typeof token !== "string" || !token || /\s/.test(token))
    throw Error("Provide the private Site token without a Bearer prefix or whitespace.");
  const deadline = now() + timeoutMs;
  let attempts = 0;
  while (true) {
    attempts += 1;
    const response = await fetchImpl(home, {
      headers: {
        ...(accessMode === "basic"
          ? { Authorization: "Basic " + token }
          : { "OAI-Sites-Authorization": "Bearer " + token }),
        "Cache-Control": "no-cache",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(Math.max(1, Math.min(15000, deadline - now()))),
    });
    const status = response.status;
    await response.body?.cancel();
    if (status === 200) return { attempts, status };
    if (status !== 401 || now() >= deadline)
      throw Error(
        "Private Site access check returned HTTP " +
          status +
          ". Confirm the current authorized token and Site access; no sharing changes or credential rotation were attempted.",
      );
    onRetry({ attempts, status });
    await sleep(Math.min(intervalMs, Math.max(0, deadline - now())));
    if (now() >= deadline)
      throw Error(
        "Private Site still returned HTTP 401 after the bounded retry window. No browser fixtures were created.",
      );
  }
}

module.exports = { waitForPrivateAccess };
