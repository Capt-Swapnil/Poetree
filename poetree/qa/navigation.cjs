function appReturn(url, home) {
  const actual = new URL(url);
  return (
    actual.origin === new URL(home).origin &&
    actual.pathname === "/" &&
    !actual.searchParams.has("code") &&
    !actual.searchParams.has("error")
  );
}

function redactError(error) {
  return String(error?.stack || error)
    .replace(
      /((?:oai-sites-authorization|authorization|cookie|set-cookie)\s*:\s*)[^\r\n]*/gi,
      "$1[redacted]",
    )
    .replace(/\?[^\s"\n]*/g, "?[redacted]");
}

function policyReturn(url, home) {
  const actual = new URL(url);
  return (
    actual.origin === new URL(home).origin &&
    ["/policies", "/policies.html"].includes(actual.pathname)
  );
}

module.exports = { appReturn, policyReturn, redactError };
