import { verifyTicket } from "./listener.mjs";
import { signRelease } from "./release.mjs";
import { verifyReboot } from "./reboot.mjs";
import { generateKeyPairSync, createPublicKey } from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { check, bounded, hash } from "./common.mjs";
import { seal, validateApproval, unseal } from "./runtime.mjs";

function save(file, value) {
  check(path.isAbsolute(file));
  fs.writeFileSync(file, value, { flag: "wx", flush: true, mode: 0o600 });
}
try {
  const [action, keyFile, source, digest, output, trustFile, ...extra] =
    process.argv.slice(2);
  check(
    (!extra.length ||
      (action === "release" &&
        extra.length === 1 &&
        path.isAbsolute(extra[0]))) &&
      path.isAbsolute(keyFile),
  );
  if (action === "keygen") {
    check(!source);
    const { privateKey, publicKey } = generateKeyPairSync("rsa", {
      modulusLength: 3072,
    });
    save(keyFile, privateKey.export({ format: "pem", type: "pkcs8" }));
    save(
      keyFile + ".pub.json",
      JSON.stringify(publicKey.export({ format: "jwk" })),
    );
  } else if (action === "reboot") {
    const plan = bounded(source);
    check(hash(JSON.stringify(plan)) === digest);
    const ticket = seal(plan, fs.readFileSync(keyFile));
    verifyReboot(ticket, bounded(trustFile));
    save(output, JSON.stringify(ticket));
  } else if (action === "release") {
    const draft = bounded(source),
      keys = bounded(trustFile);
    check(
      hash(JSON.stringify(draft.plan)) === digest &&
        keys.freeze === false &&
        keys.h3 === true &&
        keys.h3a === true &&
        keys.publisher.n !== keys.approver.n,
    );
    save(
      output,
      JSON.stringify(
        signRelease(
          draft,
          keys,
          fs.readFileSync(keyFile),
          extra.length ? fs.readFileSync(extra[0]) : undefined,
        ),
      ),
    );
  } else if (action === "listener") {
    const plan = bounded(source),
      keys = bounded(trustFile);
    check(
      hash(JSON.stringify(plan)) === digest &&
        keys.freeze === false &&
        keys.h3 === true &&
        keys.release === plan.release &&
        keys.until >= plan.expires,
    );
    const ticket = seal(plan, fs.readFileSync(keyFile));
    verifyTicket(ticket, keys);
    save(output, JSON.stringify(ticket));
  } else {
    check(
      action === "approve" &&
        path.isAbsolute(source) &&
        path.isAbsolute(trustFile),
    );
    const { plan, event } = bounded(source),
      policy = bounded(trustFile);
    check(
      hash(JSON.stringify(plan)) === digest &&
        policy.freeze === false &&
        policy.release === plan.release &&
        policy.publisher.n !== policy.approver.n,
    );
    const privateKey = fs.readFileSync(keyFile);
    check(
      createPublicKey(privateKey).export({ format: "jwk" }).n ===
        policy.approver.n,
    );
    const ticket = { event, approval: seal(plan, privateKey) };
    validateApproval(
      ticket,
      policy,
      unseal(event, policy.publisher).commits,
      Date.now(),
    );
    save(output, JSON.stringify(ticket));
  }
} catch {
  console.error(
    "Expected keygen KEY or {approve|listener|release|reboot} KEY PLAN REVIEWED_DIGEST OUTPUT TRUST, using absolute paths and fresh outputs.",
  );
  process.exitCode = 1;
}
