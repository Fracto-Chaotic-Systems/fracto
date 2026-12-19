// Offline only. Store the signing key outside the coordinator and agent homes.
import fs from "node:fs";
import path from "node:path";
import { generateKeyPairSync, sign, createPublicKey } from "node:crypto";
import { bounded, check } from "./common.mjs";
import { authorize, fingerprint } from "./workflow.mjs";

function save(file, data) {
  fs.writeFileSync(file, data, { flag: "wx", mode: 0o600, flush: true });
}
try {
  const [op, file, input, expected, output, ...rest] = process.argv.slice(2);
  check(path.isAbsolute(file) && !rest.length);
  if (op === "keygen") {
    check(!input);
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    save(file, privateKey.export({ type: "pkcs8", format: "pem" }));
    console.log(
      JSON.stringify({
        publicKey: publicKey.export({ type: "spki", format: "pem" }),
      }),
    );
  } else {
    check(op === "sign" && path.isAbsolute(input) && path.isAbsolute(output));
    const plan = bounded(input);
    check(plan.operation !== "mesh.report" && fingerprint(plan) === expected);
    const key = fs.readFileSync(file);
    const signature = sign(
      null,
      Buffer.from(JSON.stringify(plan)),
      key,
    ).toString("base64");
    authorize(
      plan,
      signature,
      () => ({ key: createPublicKey(key), until: plan.expires }),
      Date.now(),
    );
    save(output, JSON.stringify({ plan, signature }));
  }
} catch {
  console.error(
    "Check keygen KEY or sign KEY PLAN REVIEWED_DIGEST APPROVAL. Use absolute paths, fresh outputs and an unexpired maintenance plan.",
  );
  process.exitCode = 1;
}
