// Runs outside the public dist directory. Missing configuration denies access.
export default async function privatePreview(request, context) {
  const expected = globalThis.Netlify?.env.get("POETREE_PREVIEW_AUTH_SHA256");
  const headers = {
    "cache-control": "private, no-store",
    "content-type": "text/plain; charset=utf-8",
    "x-robots-tag": "noindex, nofollow",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
  };
  if (!expected || !/^[a-f0-9]{64}$/.test(expected))
    return new Response("This private preview is not configured yet.", { status: 503, headers });
  const authorization = request.headers.get("authorization") || "";
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(authorization));
  const digest = Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (digest !== expected)
    return new Response(
      "Poetree is a private preview. Enter the preview credentials to continue.",
      {
        status: 401,
        headers: {
          ...headers,
          "www-authenticate": 'Basic realm="Poetree private preview", charset="UTF-8"',
        },
      },
    );
  const cleanHeaders = new Headers(request.headers);
  cleanHeaders.delete("authorization");
  const downstream = await context.next(new Request(request, { headers: cleanHeaders }));
  const response = new Response(downstream.body, downstream);
  response.headers.set("cache-control", "private, no-store");
  response.headers.set("netlify-cdn-cache-control", "no-store");
  response.headers.set("x-robots-tag", "noindex, nofollow");
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("x-frame-options", "DENY");
  response.headers.set("referrer-policy", "no-referrer");
  return response;
}

// No caching opt-in or error bypass: every request requires authentication.
export const config = { path: "/*", onError: "fail" };
