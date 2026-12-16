const DEFAULT_METHODS = ["GET", "POST", "PUT", "DELETE", "OPTIONS"];
const DEFAULT_HEADERS = [
  "Content-Type",
  "X-Requested-With",
  "X-Fracto-Service-Token",
];
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const header_list = (values) => {
  if (
    !Array.isArray(values) ||
    values.some(
      (value) =>
        typeof value !== "string" || !TOKEN.test(value) || value.includes("*"),
    )
  )
    throw Error("CORS lists require explicit HTTP tokens");
  return [...new Set(values)].join(", ");
};

/** A browser Origin is one serialized HTTP(S) origin, never a URL/list/opaque null. */
export function cors_origin(value, { serialized = false } = {}) {
  if (typeof value !== "string" || /[\x00-\x20\x7f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      (serialized && value !== url.origin)
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Public diagnostics use wildcard CORS without retaining credentialed headers. */
export function public_cors_response(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.removeHeader("Access-Control-Allow-Credentials");
  res.vary("Origin");
}

/** Existing service policy, with one valid allow-origin and explicit token lists. */
export function create_service_cors({
  methods = DEFAULT_METHODS,
  allow_headers = DEFAULT_HEADERS,
  expose_headers = [],
  additional_origins = () => [],
  env = process.env,
} = {}) {
  const allowed_methods = header_list(methods),
    allowed_headers = header_list(allow_headers),
    exposed = header_list(expose_headers);
  return (req, res, next) => {
    const origin = cors_origin(req.headers.origin, { serialized: true });
    const ui_origin = cors_origin(
      env.FRACTO_UI_ORIGIN || `http://localhost:${env.FRACTO_UI_PORT || 3006}`,
    );
    const credentialed =
      origin &&
      (origin === ui_origin ||
        env.FRACTO_ALLOW_CORS_ALL === "true" ||
        additional_origins().some((value) => origin === cors_origin(value)));
    if (credentialed) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.vary("Origin");
    } else public_cors_response(res);
    res.setHeader("Access-Control-Allow-Methods", allowed_methods);
    res.setHeader("Access-Control-Allow-Headers", allowed_headers);
    if (exposed) res.setHeader("Access-Control-Expose-Headers", exposed);
    if (req.method === "OPTIONS") return res.status(204).end();
    next();
  };
}
