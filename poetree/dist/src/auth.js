import { profileReturnPath } from "./username-routes.js";
let config;
try {
  ({ default: config } = await import("./aws-config.js"));
} catch {
  // A local static checkout can still serve the design preview before deployment.
}

const sessionKey = "poetree.account.session";
const accessKey = "poetree.account.access";
const reauthKey = "poetree.account.reauth";
const flowKey = "poetree.account.flow";
const randomValue = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));
const base64Url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const callback = () => location.origin + "/";
export const hasSession = () => Boolean(sessionStorage.getItem(sessionKey));
export const hasBackend = Boolean(config);

export async function startAuth(mode) {
  if (!config) throw new Error("The account service has not been configured for this preview.");
  if (mode === "login" && sessionStorage.getItem(reauthKey) === "needed")
    return startAuth("reauth");
  if (mode === "reauth") {
    sessionStorage.setItem(reauthKey, "begin");
    clearSession();
    const logout = new URL("/logout", config.loginOrigin);
    logout.search = new URLSearchParams({ client_id: config.clientId, logout_uri: callback() });
    location.assign(logout);
    return;
  }
  const verifier = randomValue();
  const state = randomValue();
  const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  sessionStorage.setItem(
    flowKey,
    JSON.stringify({
      verifier,
      state,
      created: Date.now(),
      returnTo: profileReturnPath(location.pathname, location.hash),
    }),
  );
  const target = new URL(mode === "signup" ? "/signup" : "/oauth2/authorize", config.loginOrigin);
  target.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: callback(),
    response_type: "code",
    scope: "openid email aws.cognito.signin.user.admin",
    state,
    code_challenge: base64Url(new Uint8Array(challenge)),
    code_challenge_method: "S256",
  });
  location.assign(target);
}

export async function finishAuth() {
  const url = new URL(location.href);
  if (sessionStorage.getItem(reauthKey) === "begin" && !url.searchParams.has("code")) {
    sessionStorage.setItem(reauthKey, "flow");
    return startAuth("login");
  }
  if (!url.searchParams.has("code") && !url.searchParams.has("error")) return;
  const code = url.searchParams.get("code");
  const saved = JSON.parse(sessionStorage.getItem(flowKey) || "null");
  const state = url.searchParams.get("state");
  sessionStorage.removeItem(flowKey);
  for (const name of ["code", "state", "error", "error_description"]) url.searchParams.delete(name);
  history.replaceState(null, "", url);
  if (!config || !code || !saved || state !== saved.state || Date.now() - saved.created > 3600000) {
    throw new Error("Your sign-in could not be completed. Start again from Poetree.");
  }
  const result = await fetch(new URL("/oauth2/token", config.loginOrigin), {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: config.clientId,
      redirect_uri: callback(),
      code,
      code_verifier: saved.verifier,
    }),
    cache: "no-store",
  });
  if (!result.ok) throw new Error("Your sign-in has expired. Start again from Poetree.");
  const { id_token: idToken, access_token: accessToken } = await result.json();
  if (!idToken) throw new Error("Cognito did not return an account session.");
  sessionStorage.setItem(sessionKey, idToken);
  if (accessToken) sessionStorage.setItem(accessKey, accessToken);
  if (saved.returnTo && typeof saved.returnTo === "string") {
    const target = new URL(saved.returnTo, location.origin);
    if (
      target.origin === location.origin &&
      profileReturnPath(target.pathname, target.hash) === saved.returnTo
    )
      history.replaceState(null, "", saved.returnTo);
  }
  if (sessionStorage.getItem(reauthKey) === "flow") sessionStorage.setItem(reauthKey, "return");
}

export function settingsReturn() {
  if (sessionStorage.getItem(reauthKey) !== "return") return false;
  sessionStorage.removeItem(reauthKey);
  return true;
}
export function clearSession() {
  sessionStorage.removeItem(sessionKey);
  sessionStorage.removeItem(accessKey);
  sessionStorage.removeItem(flowKey);
}
export const hasSelfServiceSession = () => Boolean(sessionStorage.getItem(accessKey));
export async function cognitoRequest(action, payload = {}) {
  const accessToken = sessionStorage.getItem(accessKey);
  if (!accessToken) throw Error("Sign in again to manage password and email settings.");
  const region = new URL(config.loginOrigin).hostname.match(
    /\.auth\.([a-z0-9-]+)\.amazoncognito\.com$/,
  )?.[1];
  if (!region) throw Error("The account identity service is unavailable.");
  const response = await fetch("https://cognito-idp." + region + ".amazonaws.com/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": "AWSCognitoIdentityProviderService." + action,
    },
    body: JSON.stringify({ ...payload, AccessToken: accessToken }),
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok) {
    const type = result.__type?.split("#").at(-1);
    const errors = {
      NotAuthorizedException: "Check your current password or sign in again.",
      CodeMismatchException: "That verification code did not match.",
      ExpiredCodeException: "This verification code expired. Request another code.",
      AliasExistsException: "That email is already associated with another account.",
      InvalidPasswordException: "Choose a stronger password of at least 12 characters.",
      TooManyRequestsException: "Please wait before trying again.",
      LimitExceededException: "Please wait before requesting another verification code.",
    };
    throw Error(errors[type] || result.message || "The account change could not be completed.");
  }
  return result;
}

export async function getAccount(path = "", method = "GET", body) {
  return request("/account" + path, { method, body, authenticated: true });
}

export async function request(path, { method = "GET", body, authenticated = false } = {}) {
  const token = sessionStorage.getItem(sessionKey);
  if (!config) throw new Error("The AWS backend is unavailable in this preview.");
  if (authenticated && !token) throw new Error("Sign in to continue.");
  const headers = authenticated ? { Authorization: "Bearer " + token } : {};
  if (body) headers["Content-Type"] = "application/json";
  const result = await fetch(config.accountOrigin + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (result.status === 401 && authenticated) {
    clearSession();
    sessionStorage.setItem(reauthKey, "needed");
    throw new Error("Your session has expired. Sign in again to continue.");
  }
  const data = await result.json();
  if (!result.ok) {
    const error = new Error(data.error || "The account service is unavailable. Please retry.");
    error.code = data.code;
    error.status = result.status;
    throw error;
  }
  return data;
}

export function signOut() {
  clearSession();
  sessionStorage.removeItem(reauthKey);
  const url = new URL("/logout", config.loginOrigin);
  url.search = new URLSearchParams({ client_id: config.clientId, logout_uri: callback() });
  location.assign(url);
}

const regionCodes =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW";

export function countries(language = "en") {
  const names = new Intl.DisplayNames([language], { type: "region" });
  return regionCodes
    .split(" ")
    .map((code) => [code, names.of(code)])
    .sort((a, b) => a[1].localeCompare(b[1], language));
}
