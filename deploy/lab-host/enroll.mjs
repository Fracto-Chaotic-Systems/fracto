// Offline issuance and interactive pairing share the same signed enrollment format.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, fork } from "node:child_process";
import tls from "node:tls";
import os from "node:os";
import { once } from "node:events";
import { createInterface } from "node:readline/promises";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual as same } from "node:util";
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
  supportedWindows,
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
  exact,
  digest,
  version,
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
  return issueGrant(
    home,
    issuer,
    bounded(input),
    fingerprint,
    (packet) => write(output, packet),
    now,
    false,
  );
}
function verifyInvitation({ invite, signature }, fingerprint, now) {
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
  return pubkey;
}
function issueGrant(home, issuer, request, fingerprint, save, now, pairing) {
  const pubkey = verifyInvitation(request, fingerprint, now);
  const { id, ip, nonce, expires } = request.invite;
  const { ca, endpoint } = policy(home);
  check(
    pin(ca) === pin(secret(path.join(issuer, "ca.crt"))) && ip !== endpoint.ip,
    "issuer-or-address-mismatch",
  );
  return update(home, (r) => {
    if (pairing)
      check(!Object.hasOwn(r.agents, id), "identity-already-registered");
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
    if (pairing) check(Date.now() < expires, "expired-invitation");
    fs.writeFileSync(used, id, { flag: "wx" });
    save({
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
  return acceptGrant(home, bounded(input), authority, now);
}
function acceptGrant(home, { grant, signature }, authority, now) {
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

// Pairing is a short-lived, single-purpose TLS protocol. The management
// listener never accepts a connection without a client certificate.
const windowMs = 5 * 60_000;
const pairingPort = 9444;
// Keep the unprivileged TLS broker restricted to this file and common.mjs.
const { listenerOnly, installed, current, pinsAt, loadArtifact } =
  process.argv[2] === "pair-broker" ? {} : await import("./listener.mjs");
const authorityFile = "pairing.json";
function listenerBinding(home, release) {
  if (!fs.existsSync(path.join(home, "listener-keys.json"))) return {};
  check(listenerOnly(home, release), "read-only-install-required");
  const m = installed(home, current(home));
  return { listener: hash(JSON.stringify([pinsAt(home), m.digest])) };
}

function checkProfile(p) {
  exact(p, [
    "ca",
    "endpoint",
    "server",
    "members",
    "release",
    "bundle",
    ...(p.listener ? ["listener"] : []),
  ]);
  if (p.listener) check(digest(p.listener));
  exact(p.endpoint, ["ip", "port"]);
  address(p.endpoint.ip);
  check(
    Number.isInteger(p.endpoint.port) &&
      p.endpoint.port > 1024 &&
      p.endpoint.port <= 65535 &&
      ![3000, pairingPort].includes(p.endpoint.port) &&
      digest(p.server) &&
      digest(p.release) &&
      new X509Certificate(p.ca).ca &&
      /^1\.\d+\.\d+$/.test(p.bundle),
  );
  const ips = Object.values(p.members);
  check(
    ips.length > 0 &&
      ips.length <= 32 &&
      new Set(ips).size === ips.length &&
      !ips.includes(p.endpoint.ip),
  );
  for (const [id, ip] of Object.entries(p.members)) identity(id, ip);
  return p;
}
export function pairingProfile(home, members, bundle) {
  const { ca, endpoint, catalog } = policy(home);
  const server = pin(secret(path.join(home, "server.crt")));
  return checkProfile({
    ca,
    endpoint,
    server,
    members,
    release: catalog.release,
    ...listenerBinding(home, catalog.release),
    bundle,
  });
}
function readOnly(home) {
  for (const file of [
    "maintenance",
    "deployment",
    "runtime-trust",
    "listener-window",
    "applied-release",
  ])
    check(
      !fs.existsSync(path.join(home, file + ".json")),
      "read-only-install-required",
    );
  check(fs.existsSync(path.join(home, "HOLD")), "hold-required");
  if (fs.existsSync(path.join(home, "listener-keys.json")))
    check(listenerOnly(home, pinsAt(home).release));
}
function unregistered(home, id, ip) {
  const { agents } = bounded(path.join(home, "registry.json"));
  check(
    !Object.hasOwn(agents, id) &&
      !Object.values(agents).some((a) => a.ip === ip),
    "identity-already-registered",
  );
}
function sendFrame(socket, data) {
  socket.write(JSON.stringify(data) + "\n");
}
function frame(socket, limit, timeout) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const buffers = [];
    const timer = setTimeout(fail, timeout);
    function cleanup() {
      clearTimeout(timer);
      socket.off("close", fail);
      socket.off("data", data);
      socket.pause();
    }
    function fail() {
      cleanup();
      reject(Error("pairing-closed"));
    }
    function data(buf) {
      size += buf.length;
      if (size > limit) return fail();
      buffers.push(buf);
      const n = buf.indexOf(10);
      if (n === -1) return;
      if (n !== buf.length - 1) return fail();
      try {
        const raw = Buffer.concat(buffers).toString("utf8").slice(0, -1);
        const obj = JSON.parse(raw);
        check(JSON.stringify(obj) === raw);
        cleanup();
        resolve(obj);
      } catch {
        fail();
      }
    }
    if (socket.destroyed) return fail();
    socket.once("close", fail);
    socket.on("data", data);
    socket.resume();
  });
}
// Each end independently derives the display value from this TLS session
// and the exact signed request. A code is never accepted as a credential.
function displayCode(socket, invite) {
  const bytes = socket.exportKeyingMaterial(
    4,
    "EXPORTER-Fracto-Pair-v1",
    Buffer.from(hash(JSON.stringify(invite)), "hex"),
  );
  const digits = String(bytes.readUInt32BE(0) % 100000000).padStart(8, "0");
  return digits.slice(0, 4) + "-" + digits.slice(4);
}
function checkPair(packet, profile, ip, challenge, until) {
  exact(packet, ["invite", "signature"]);
  const { invite: i } = packet;
  exact(i, [
    "id",
    "ip",
    "nonce",
    "pub",
    "expires",
    "challenge",
    "release",
    "host",
    "node",
    "bundle",
    ...(profile.listener ? ["listener"] : []),
  ]);
  check(
    i.ip === ip &&
      Object.hasOwn(profile.members, i.id) &&
      profile.members[i.id] === ip &&
      uuid(challenge) &&
      challenge === i.challenge &&
      i.release === profile.release &&
      i.expires === until &&
      until <= Date.now() + windowMs + 5000 &&
      i.listener === profile.listener &&
      i.bundle === profile.bundle &&
      typeof i.host === "string" &&
      /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/.test(i.host) &&
      supportedWindows(i.node) &&
      typeof i.pub === "string" &&
      i.pub.length < 512 &&
      typeof packet.signature === "string" &&
      packet.signature.length < 160,
  );
  const fingerprint = hash(JSON.stringify(i));
  check(pem(verifyInvitation(packet, fingerprint, Date.now())) === i.pub);
  return fingerprint;
}

// This child receives only public settings and the TLS server identity.
// No issuer path, operator credentials, enrollment policy writes or shell.
async function broker({ profile, cert, key, until, port }) {
  const peers = new Set(Object.values(profile.members));
  const attempts = new Map(),
    active = new Map(),
    sockets = new Set();
  const notice = (kind, ip) => process.send({ kind, ip });
  const server = tls.createServer(
    { cert, key, minVersion: "TLSv1.3", handshakeTimeout: 5000 },
    async (socket) => {
      const ip = socket.remoteAddress;
      const challenge = randomUUID();
      try {
        check(peers.has(ip) && !active.has(ip) && Date.now() < until);
        active.set(ip, { socket, challenge });
        sendFrame(socket, { challenge, until });
        const packet = await frame(socket, 2048, 8000);
        checkPair(packet, profile, ip, challenge, until);
        const code = displayCode(socket, packet.invite);
        process.send({ kind: "invite", packet, ip, challenge, code });
        socket.on("data", () => socket.destroy());
        socket.resume();
      } catch {
        notice("denied", ip);
        socket.destroy();
      }
    },
  );
  server.maxConnections = 40;
  server.prependListener("connection", (socket) => {
    const ip = socket.remoteAddress;
    const count = attempts.get(ip) ?? 0;
    if (!peers.has(ip) || count >= 5 || Date.now() >= until) {
      if (!peers.has(ip) && !attempts.has("unknown")) {
        notice("outside-roster", null);
        attempts.set("unknown", 1);
      }
      socket.destroy();
      return;
    }
    attempts.set(ip, count + 1);
    if (count + 1 === 5) notice("quota-exhausted", ip);
    sockets.add(socket);
    socket.on("error", () => {});
    socket.once("close", () => sockets.delete(socket));
  });
  server.on("secureConnection", (socket) => {
    const ip = socket.remoteAddress;
    socket.on("error", () => {});
    socket.once("close", () => {
      const a = active.get(ip);
      if (a?.socket === socket) {
        active.delete(ip);
        process.send({ kind: "closed", ip, challenge: a.challenge });
      }
    });
  });
  const stop = () => {
    for (const s of sockets) s.destroy();
    server.close();
    process.exit(0);
  };
  setTimeout(stop, Math.max(1, until - Date.now()));
  process.on("message", ({ ip, challenge, grant }) => {
    const a = active.get(ip);
    if (a?.challenge !== challenge || !a || Date.now() >= until) return;
    a.socket.end(JSON.stringify(grant ?? { denied: true }) + "\n");
  });
  server.listen(port, profile.endpoint.ip);
  await once(server, "listening");
  process.send({ kind: "ready", port: server.address().port });
}

export async function openPairing(
  home,
  issuer,
  profile,
  confirm,
  options = {},
) {
  readOnly(home);
  checkProfile(profile);
  check(
    same(pairingProfile(home, profile.members, profile.bundle), profile),
    "stale-pairing-package",
  );
  check(
    pin(secret(path.join(issuer, "ca.crt"))) === pin(profile.ca),
    "wrong-issuer",
  );
  const duration = options.duration ?? windowMs;
  check(Number.isInteger(duration) && duration > 0 && duration <= windowMs);
  const until = Date.now() + duration;
  const key = secret(path.join(home, "server.key")).toString();
  const cert = secret(path.join(home, "server.crt")).toString();
  check(
    new X509Certificate(cert).checkPrivateKey(createPrivateKey(key)),
    "wrong-server-key",
  );
  const file = import.meta.filename;
  const child = fork(file, ["pair-broker"], {
    env: { SystemRoot: process.env.SystemRoot ?? "" },
    silent: true,
    windowsHide: true,
    execArgv: [
      "--permission",
      "--allow-fs-read=" + file,
      "--allow-fs-read=" + path.join(import.meta.dirname, "common.mjs"),
    ],
  });
  const record = (action, ip, id) => {
    const row = { at: Date.now(), action, ip, id };
    fs.appendFileSync(
      path.join(home, "pairing-audit.jsonl"),
      JSON.stringify(row) + "\n",
      { mode: 0o600 },
    );
    options.log?.(row);
  };
  const pending = new Map(),
    used = new Set(),
    issued = new Set();
  let queue = Promise.resolve();
  const close = () => {
    for (const abort of pending.values()) abort.abort();
    if (child.connected) child.disconnect();
  };
  const done = once(child, "exit").then(async () => {
    for (const abort of pending.values()) abort.abort();
    await queue;
    record("window-closed");
    return [...issued];
  });
  const ready = once(child, "message");
  child.send({ profile, until, port: options.port ?? pairingPort, key, cert });
  try {
    const [start] = await Promise.race([
      ready,
      done.then(() => {
        throw Error("pairing-listener-unavailable");
      }),
    ]);
    check(start.kind === "ready");
    record("window-open");
    child.on("message", (msg) => {
      const { ip, challenge, kind } = msg;
      if (kind === "closed") {
        pending.get(challenge)?.abort();
        return;
      }
      if (kind !== "invite") {
        record(kind, ip);
        return;
      }
      const abort = new AbortController();
      pending.set(challenge, abort);
      queue = queue
        .then(async () => {
          let grant, id;
          try {
            const { packet, code } = msg;
            const fingerprint = checkPair(
              packet,
              profile,
              ip,
              challenge,
              until,
            );
            const i = packet.invite;
            id = i.id;
            check(!used.has(i.nonce) && /^\d{4}-\d{4}$/.test(code));
            used.add(i.nonce);
            unregistered(home, id, ip);
            check(!abort.signal.aborted && child.connected);
            record("prompt", ip, id);
            const yes = await confirm(
              {
                id,
                ip,
                host: i.host,
                node: i.node,
                bundle: i.bundle,
                code,
                until,
              },
              abort.signal,
            );
            check(
              yes === true &&
                !abort.signal.aborted &&
                child.connected &&
                Date.now() < until,
              "denied",
            );
            readOnly(home);
            check(
              same(
                pairingProfile(home, profile.members, profile.bundle),
                profile,
              ),
            );
            issueGrant(
              home,
              issuer,
              packet,
              fingerprint,
              (p) => {
                grant = p;
              },
              Date.now(),
              true,
            );
            issued.add(id);
            record("approved", ip, id);
          } catch {
            grant = null;
            record("rejected", ip, id);
          } finally {
            pending.delete(challenge);
            if (child.connected && !abort.signal.aborted)
              child.send({ ip, challenge, grant });
          }
        })
        .catch(close);
    });
    return { port: start.port, close, done, until, record };
  } catch (e) {
    close();
    throw e;
  }
}
function newAgent(home) {
  readOnly(home);
  for (const name of [
    "registry.json",
    "identity.json",
    "agent.key",
    "agent.crt",
    "policy.json",
  ])
    check(!fs.existsSync(path.join(home, name)), "existing-enrollment");
}
export async function pairAgent(
  home,
  profile,
  id,
  ip,
  display,
  port = pairingPort,
) {
  checkProfile(profile);
  identity(id, ip);
  check(profile.members[id] === ip, "host-not-allowed");
  newAgent(home);
  check(
    listenerBinding(home, profile.release).listener === profile.listener,
    "listener-binding",
  );
  const socket = tls.connect({
    host: profile.endpoint.ip,
    localAddress: ip,
    port,
    ca: profile.ca,
    minVersion: "TLSv1.3",
    rejectUnauthorized: true,
  });
  const nonce = randomUUID(),
    pending = path.join(home, nonce + ".pending");
  const timer = setTimeout(
    () => socket.destroy(Error("pairing-timeout")),
    windowMs + 10000,
  );
  socket.on("error", () => {});
  try {
    socket.setTimeout(10000, () => socket.destroy(Error("connection-timeout")));
    await once(socket, "secureConnect");
    socket.setTimeout(0);
    check(
      socket.authorized &&
        hash(socket.getPeerCertificate().raw) === profile.server,
      "wrong-coordinator",
    );
    const { challenge, until } = await frame(socket, 256, 8000);
    const invite = {
      id,
      ip,
      nonce,
      pub: key(pending),
      expires: until,
      challenge,
      release: profile.release,
      host: os.hostname(),
      node: process.versions.node,
      ...listenerBinding(home, profile.release),
      bundle: profile.bundle,
    };
    const packet = { invite, signature: signed(invite, secret(pending)) };
    checkPair(packet, profile, ip, challenge, until);
    display({ id, ip, code: displayCode(socket, invite), until });
    sendFrame(socket, packet);
    const response = await frame(
      socket,
      65536,
      Math.max(1, until - Date.now()),
    );
    const g = response.grant;
    check(
      g?.id === id &&
        g.ip === ip &&
        g.nonce === nonce &&
        g.expires === until &&
        same(g.policy.endpoint, profile.endpoint) &&
        g.policy.catalog.release === profile.release,
      "pairing-not-approved",
    );
    catalogCheck(g.policy.catalog);
    newAgent(home);
    return acceptGrant(home, response, pin(profile.ca), Date.now());
  } finally {
    clearTimeout(timer);
    socket.destroy();
    if (fs.existsSync(pending)) fs.unlinkSync(pending);
  }
}

async function pairingCLI([action, home, ...args]) {
  const { files, bundleVersion } = await import("./listener.mjs");
  if (action === "profile") {
    const [folder, members] = args;
    readOnly(home);
    const profile = pairingProfile(home, bounded(members), bundleVersion);
    if (profile.listener) {
      const artifact = loadArtifact(home, current(home));
      const meta = installed(home, current(home));
      check(meta.version === bundleVersion, "use-current-tools");
      for (const f of files)
        fs.writeFileSync(path.join(folder, f), artifact.archive[f], {
          flag: "wx",
        });
      write(path.join(folder, "bundle.json"), artifact);
      write(path.join(folder, "listener-keys.json"), pinsAt(home));
      write(path.join(folder, "catalog.json"), policy(home).catalog);
      write(path.join(folder, authorityFile), profile);
      return;
    }
    for (const f of [...files, "catalog.json"]) {
      const source = path.join(import.meta.dirname, f);
      check(fs.lstatSync(source).isFile());
      fs.copyFileSync(source, path.join(folder, f), fs.constants.COPYFILE_EXCL);
    }
    const bundle = path.join(import.meta.dirname, "bundle.json");
    if (fs.existsSync(bundle))
      fs.copyFileSync(
        bundle,
        path.join(folder, "bundle.json"),
        fs.constants.COPYFILE_EXCL,
      );
    write(path.join(folder, authorityFile), profile);
    return;
  }
  const profile = checkProfile(
    bounded(path.join(import.meta.dirname, authorityFile)),
  );
  check(profile.bundle === bundleVersion, "wrong-tools");
  if (action === "join") {
    await pairAgent(home, profile, args[0], args[1], ({ id, ip, code }) =>
      console.log(
        "Read-only enrollment",
        id,
        ip,
        "Pairing code",
        code,
        "\nCompare on the coordinator before approving.",
      ),
    );
    return;
  }
  check(
    action === "pair" && process.stdin.isTTY && process.stdout.isTTY,
    "interactive-console-required",
  );
  const { client } = await import("./network.mjs");
  const send = client(home, "observer");
  const status = await send("hosts");
  check(
    status.hold === "read-only" &&
      status.release === profile.release &&
      status.version === version,
  );
  const { agents } = bounded(path.join(home, "registry.json"));
  const members = Object.keys(profile.members).filter(
    (id) =>
      !Object.hasOwn(agents, id) &&
      !Object.values(agents).some((a) => a.ip === profile.members[id]),
  );
  check(members.length, "no-new-members");
  const approved = new Set();
  const broker = await openPairing(
    home,
    args[0],
    profile,
    async (d, signal) => {
      console.log(
        "\nRead-only enrollment",
        d.id,
        d.ip,
        d.host,
        "Node",
        d.node,
        "Tools",
        d.bundle,
        "\nPairing code",
        d.code,
      );
      const prompt = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      prompt.once("SIGINT", () => broker.close());
      try {
        return (
          (
            await prompt.question(
              "Same code on the intended machine? Approve [y/N] ",
              { signal },
            )
          )
            .trim()
            .toLowerCase() === "y"
        );
      } finally {
        prompt.close();
      }
    },
    {
      log: (row) => {
        console.log(row.action, row.id ?? "", row.ip ?? "");
        if (row.action === "approved") approved.add(row.id);
      },
    },
  );
  console.log(
    "Pairing window until",
    new Date(broker.until).toISOString(),
    "Eligible IDs",
    members.join(", "),
  );
  let closed = false,
    heartbeatDeadline = broker.until + 30000;
  broker.done.then(() => {
    closed = true;
    heartbeatDeadline = Math.min(heartbeatDeadline, Date.now() + 30000);
  });
  try {
    const online = new Set();
    while (
      !closed ||
      (online.size < approved.size && Date.now() < heartbeatDeadline)
    ) {
      await delay(1000);
      if (!approved.size) continue;
      for (const h of (await send("hosts")).hosts) {
        if (
          approved.has(h.id) &&
          !online.has(h.id) &&
          h.online &&
          h.enabled &&
          h.ip === profile.members[h.id]
        ) {
          online.add(h.id);
          broker.record("online", h.ip, h.id);
          console.log(
            "Verified authenticated heartbeat",
            h.id,
            h.ip,
            h.agentNode,
            h.availability,
          );
        }
      }
      if (online.size === members.length) break;
    }
    for (const id of approved)
      if (!online.has(id)) {
        broker.record("missing-heartbeat", profile.members[id], id);
        throw Error("approved-but-no-heartbeat");
      }
    for (const id of members)
      if (!online.has(id)) console.log("Not enrolled", id);
    check(online.size > 0, "no-agents-enrolled");
  } finally {
    broker.close();
  }
}
if (
  process.argv[1] &&
  path.relative(import.meta.filename, path.resolve(process.argv[1])) === ""
) {
  if (process.argv[2] === "pair-broker") {
    check(
      process.send &&
        process.permission &&
        !process.permission.has("fs.write") &&
        !process.permission.has("child") &&
        !process.permission.has(
          "fs.read",
          path.join(import.meta.dirname, "ca.key"),
        ),
    );
    process.once("message", (opts) =>
      broker(opts).catch(() => process.exit(1)),
    );
    process.once("disconnect", () => process.exit(0));
  } else {
    pairingCLI(process.argv.slice(2)).catch((e) => {
      console.error(
        "Enrollment stopped",
        /^[a-z-]{2,64}$/.test(e.message)
          ? e.message
          : (e.code ?? "check-settings"),
      );
      process.exitCode = 1;
    });
  }
}
