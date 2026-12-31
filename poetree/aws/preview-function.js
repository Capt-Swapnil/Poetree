// CloudFront Functions runtime 2.0. The deployment substitutes only the digest.
var crypto = require("crypto");
function handler(event) {
  var request = event.request;
  var authorization = request.headers.authorization;
  var digest = crypto.createHash("sha256").update(authorization ? authorization.value : "").digest("hex");
  if (digest !== "__PREVIEW_AUTH_DIGEST__") {
    return {
      statusCode: 401,
      statusDescription: "Unauthorized",
      headers: {
        "www-authenticate": { value: 'Basic realm="Poetree private preview", charset="UTF-8"' },
        "cache-control": { value: "no-store" },
        "content-type": { value: "text/plain; charset=utf-8" },
      },
      body: "Poetree is a private preview. Enter the preview credentials to continue.",
    };
  }
  delete request.headers.authorization;
  if (request.uri === "/") request.uri = "/index.html";
  if (request.uri === "/policies" || request.uri === "/policies/") request.uri = "/policies.html";
  return request;
}
