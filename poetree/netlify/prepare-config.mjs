import { readFileSync, writeFileSync } from "node:fs";
const config = JSON.parse(readFileSync(new URL("./public-config.json", import.meta.url), "utf8"));
if (!/^[a-z0-9]{10,128}$/.test(config.clientId)) throw Error("Invalid public Cognito client ID.");
for (const name of ["loginOrigin", "accountOrigin"]) {
  const url = new URL(config[name]);
  if (url.protocol !== "https:" || url.origin !== config[name])
    throw Error("Use HTTPS origins without credentials, paths or query strings.");
}
writeFileSync(
  new URL("../dist/src/aws-config.js", import.meta.url),
  "export default " + JSON.stringify(config, null, 2) + ";\n",
);
console.log("Public AWS frontend configuration prepared.");
