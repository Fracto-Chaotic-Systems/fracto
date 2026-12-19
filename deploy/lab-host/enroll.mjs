// Offline enrollment only. Nothing on the network can issue credentials.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  createPublicKey,
  createPrivateKey,
  generateKeyPairSync,
  randomUUID,
  randomBytes,
  sign,
  verify,
  X509Certificate,
} from "node:crypto";
import {
  address,
  identity,
  check,
  hash,
  pin,
  read,
  write,
  bounded,
  policy,
  uuid,
  catalogCheck,
} from "./common.mjs";

const pem = (key) => key.export({ type: "spki", format: "pem" }).toString();
const secret = (file) => fs.readFileSync(file);
function key(file) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  fs.writeFileSync(file, privateKey.export({ format: "pem", type: "pkcs8" }), {
    flag: "wx",
    mode: 0o600,
  });
  return pem(publicKey);
}
function openssl(args) {
  const bin =
    process.platform === "win32"
      ? path.join(process.env.ProgramFiles, "Git", "usr", "bin", "openssl.exe")
      : "/usr/bin/openssl";
  return execFileSync(bin, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 15000,
    windowsHide: true,
  });
}
function issue(issuer, subject, publicKey, ip) {
  const dir = fs.mkdtempSync(path.join(issuer, "cert-"));
  try {
    const ext = path.join(dir, "extensions.cnf"),
      pub = path.join(dir, "public.pem");
    fs.writeFileSync(pub, publicKey);
    fs.writeFileSync(
      ext,
      "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=" +
        (ip ? "serverAuth\nsubjectAltName=IP:" + address(ip) : "clientAuth") +
        "\n",
    );
    return openssl([
      "x509",
      "-new",
      "-force_pubkey",
      pub,
      "-subj",
      "/CN=" + subject,
      "-CA",
      path.join(issuer, "ca.crt"),
      "-CAkey",
      path.join(issuer, "ca.key"),
      "-set_serial",
      "0x" + randomBytes(16).toString("hex"),
      "-days",
      "90",
      "-extfile",
      ext,
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const signed = (value, key) =>
  sign("sha256", Buffer.from(JSON.stringify(value)), key).toString("base64");
export function initialize(home, issuer, ip, port, catalog) {
  const endpoint = { ip: address(ip), port };
  check(
    Number.isInteger(port) && port > 1024 && port <= 65535 && port !== 3000,
  );
  catalogCheck(catalog);
  check(path.resolve(home) !== path.resolve(issuer));
  const caKey = path.join(issuer, "ca.key");
  key(caKey);
  const ca = openssl([
    "req",
    "-new",
    "-x509",
    "-key",
    caKey,
    "-days",
    "730",
    "-subj",
    "/CN=Fracto Lab H1",
    "-addext",
    "basicConstraints=critical,CA:TRUE",
    "-addext",
    "keyUsage=critical,keyCertSign,digitalSignature,cRLSign",
  ]);
  fs.writeFileSync(path.join(issuer, "ca.crt"), ca, { flag: "wx" });
  write(path.join(home, "policy.json"), {
    catalog,
    endpoint,
    ca,
    signature: signed({ catalog, endpoint }, secret(caKey)),
  });
  const registry = { agents: {}, clients: {} };
  for (const name of ["server", "operator", "observer"]) {
    const crt = issue(
      issuer,
      name,
      key(path.join(home, name + ".key")),
      name === "server" ? ip : null,
    );
    fs.writeFileSync(path.join(home, name + ".crt"), crt, { flag: "wx" });
    if (name !== "server") registry.clients[name] = pin(crt);
  }
  write(path.join(home, "registry.json"), registry);
  return { endpoint, authority: pin(ca), release: catalog.release };
}
export function request(home, id, ip, output, now = Date.now()) {
  identity(id, ip);
  const nonce = randomUUID(),
    pub = key(path.join(home, nonce + ".pending"));
  const invite = { id, ip, nonce, pub, expires: now + 30 * 60000 };
  const signature = signed(invite, secret(path.join(home, nonce + ".pending")));
  write(output, { invite, signature });
  return {
    id,
    ip,
    fingerprint: hash(JSON.stringify(invite)),
    expires: invite.expires,
  };
}
function update(home, fn) {
  const lock = path.join(home, "registry.lock"),
    file = path.join(home, "registry.json");
  fs.mkdirSync(lock);
  try {
    const r = read(file);
    const value = fn(r);
    write(file, r);
    return value;
  } finally {
    fs.rmdirSync(lock);
  }
}
export function approve(
  home,
  issuer,
  input,
  fingerprint,
  output,
  now = Date.now(),
) {
  const { invite, signature } = bounded(input);
  const { id, ip, nonce, expires, pub } = invite;
  identity(id, ip);
  check(
    uuid(nonce) &&
      Number.isSafeInteger(expires) &&
      now < expires &&
      expires <= now + 30 * 60000,
    "expired-invitation",
  );
  const pubkey = createPublicKey(pub);
  check(
    hash(JSON.stringify(invite)) === fingerprint &&
      pubkey.asymmetricKeyDetails.namedCurve === "prime256v1" &&
      verify(
        "sha256",
        Buffer.from(JSON.stringify(invite)),
        pubkey,
        Buffer.from(signature, "base64"),
      ),
    "bad-fingerprint",
  );
  const { ca, endpoint } = policy(home);
  check(
    pin(ca) === pin(secret(path.join(issuer, "ca.crt"))) && ip !== endpoint.ip,
    "issuer-or-address-mismatch",
  );
  return update(home, (r) => {
    check(
      !Object.entries(r.agents).some(([name, a]) => name !== id && a.ip === ip),
      "duplicate-address",
    );
    const used = path.join(issuer, nonce + ".used");
    check(!fs.existsSync(used), "already-used");
    const cert = issue(issuer, id, pem(pubkey));
    const grant = {
      id,
      ip,
      nonce,
      expires,
      cert,
      policy: read(path.join(home, "policy.json")),
    };
    fs.writeFileSync(used, id, { flag: "wx" });
    write(output, {
      grant,
      signature: signed(grant, secret(path.join(issuer, "ca.key"))),
    });
    r.agents[id] = { ip, cert: pin(cert), enabled: true };
    return { id, ip, authority: pin(ca) };
  });
}
export function revoke(home, id) {
  return update(home, (r) => {
    check(Object.hasOwn(r.agents, id));
    r.agents[id].enabled = false;
    return { revoked: id };
  });
}
export function accept(home, input, authority, now = Date.now()) {
  const { grant, signature } = bounded(input);
  const { id, ip, nonce, expires, cert, policy: bundle } = grant;
  identity(id, ip);
  const ca = new X509Certificate(bundle.ca),
    crt = new X509Certificate(cert);
  check(
    pin(bundle.ca) === authority &&
      crt.verify(ca.publicKey) &&
      uuid(nonce) &&
      now < expires &&
      verify(
        "sha256",
        Buffer.from(JSON.stringify(grant)),
        ca.publicKey,
        Buffer.from(signature, "base64"),
      ),
    "untrusted-grant",
  );
  const pending = path.join(home, nonce + ".pending");
  check(crt.checkPrivateKey(createPrivateKey(secret(pending))), "wrong-key");
  write(path.join(home, "policy.json"), bundle);
  policy(home);
  fs.renameSync(pending, path.join(home, "agent.key"));
  fs.writeFileSync(path.join(home, "agent.crt"), cert, { mode: 0o600 });
  write(path.join(home, "identity.json"), { id, ip });
  return { id, ip };
}
export function admin(home, [action, ...args]) {
  if (action === "init") {
    const [issuer, ip, port = "9443"] = args;
    return initialize(
      home,
      issuer,
      ip,
      Number(port),
      read(path.join(home, "catalog.json")),
    );
  }
  if (action === "request") return request(home, ...args.slice(0, 3));
  if (action === "approve") return approve(home, ...args.slice(0, 4));
  if (action === "accept") return accept(home, ...args.slice(0, 2));
  if (action === "revoke") return revoke(home, args[0]);
  throw Error("unknown-admin-command");
}
