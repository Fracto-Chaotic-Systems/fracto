import path from "node:path";
import fs from "node:fs";
import { createPublicKey } from "node:crypto";
import { pathToFileURL } from "node:url";
import { bounded, check, localPath, write, hash, version } from "./common.mjs";
import {
  installed,
  current,
  stage,
  pinsAt,
  verifyArtifact,
  bundleVersion,
  files,
} from "./listener.mjs";

const home = import.meta.dirname;
if (["bootstrap", "validate"].includes(process.argv[2])) {
  const source = process.argv[3],
    keys =
      process.argv[2] === "validate"
        ? bounded(process.argv[4], 8192)
        : pinsAt(home);
  for (const jwk of [keys.publisher, keys.approver]) {
    check(
      jwk.kty === "RSA" &&
        jwk.e === "AQAB" &&
        Object.keys(jwk).length === 3 &&
        createPublicKey({ key: jwk, format: "jwk" }).asymmetricKeyDetails
          .modulusLength === 3072,
      "invalid-listener-pin",
    );
  }
  const artifact = bounded(localPath(source, "bundle.json"), 2 ** 21);
  const m = verifyArtifact(artifact, keys.publisher);
  check(
    keys.approver.n !== keys.publisher.n &&
      m.version === bundleVersion &&
      m.contract.catalog === version,
  );
  for (const f of files)
    check(
      hash(fs.readFileSync(localPath(source, f))) === m.files[f],
      "bootstrap-mismatch",
    );
  if (process.argv[2] === "bootstrap") {
    check(!fs.existsSync(path.join(home, "active.json")));
    stage(home, artifact, keys.publisher);
    write(path.join(home, "active.json"), { digest: m.digest });
  }
} else {
  check(process.argv[2] === home);
  const m = installed(home, current(home));
  await import(
    pathToFileURL(localPath(home, "versions", m.digest, "labctl.mjs"))
  );
}
