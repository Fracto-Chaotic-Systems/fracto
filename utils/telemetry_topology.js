import { service_ids } from "@fracto/sdk/utils/TelemetryContract.js";
import { telemetry_endpoints } from "@fracto/sdk/utils/TelemetryEndpoints.js";
import { createHash } from "node:crypto";
export function telemetry_topology(env = process.env) {
  const deploymentId = env.FRACTO_TELEMETRY_DEPLOYMENT_ID;
  const names = ["SERVER", "DATA", "ASSET", "TILES", "ADMIN", "UI", "AI"];
  const nodes = service_ids.map((serviceId, i) => ({
    id: `${deploymentId}/${serviceId}`,
    serviceId,
    name: serviceId,
    role: i === 0 ? "orchestrator" : "service",
    port: Number(env[`FRACTO_${names[i]}_PORT`] || 3001 + i),
    dependencies: [],
  }));
  const externalEndpoints = [
    {
      id: "external/unknown",
      name: "Other external endpoint",
      kind: "external",
      opaque: true,
    },
  ];
  if (env.FRACTO_TILE_REMOTE_BASE_URL)
    externalEndpoints.push({
      id: "external/ec2-tile-source",
      name: "EC2 tile source",
      kind: "tile_source",
      opaque: true,
    });
  try {
    Object.keys(JSON.parse(env.FRACTO_DATABASE_SYNC_PEERS || "{}"))
      .sort()
      .slice(0, 63)
      .forEach((_, i) =>
        externalEndpoints.push({
          id: `external/mesh-peer-${i + 1}`,
          name: `Mesh peer ${i + 1}`,
          kind: "mesh_peer",
          opaque: true,
        }),
      );
  } catch {
    /* Unknown peers remain opaque. */
  }
  for (const endpoint of telemetry_endpoints(env))
    if (!externalEndpoints.some((item) => item.id === endpoint.id)) {
      const { origin: _privateOrigin, ...safe } = endpoint;
      externalEndpoints.push(safe);
    }
  const stages = [
    "tile.lookup",
    "tile.memory",
    "tile.disk",
    "tile.source",
    "tile.fetch",
    "tile.cache",
    "mesh.claim",
    "mesh.build",
    "mesh.validate",
    "mesh.publish",
    "mesh.commit",
    "mesh.share",
    "mesh.receive",
    "tile.lookup.waiter",
    "tile.evict",
    "mesh.queue",
    "mesh.worker",
    "mesh.production",
    "mesh.receive.accepted",
  ];
  const activityStages = stages.map((id) => ({
    id: `${deploymentId}/fracto-tiles-server/${id}`,
    operation: id,
    ownerNodeId: `${deploymentId}/fracto-tiles-server`,
    resourceType: id.startsWith("tile") ? "tile" : "mesh",
  }));
  for (const node of nodes)
    for (const operation of ["http.server", "http.client"])
      activityStages.push({
        id: `${node.id}/${operation}`,
        operation,
        ownerNodeId: node.id,
        resourceType: "http",
      });
  for (const operation of ["mesh.share", "mesh.share.preview"])
    activityStages.push({
      id: `${deploymentId}/fracto-admin-server/${operation}`,
      operation,
      ownerNodeId: `${deploymentId}/fracto-admin-server`,
      resourceType: "mesh",
    });
  // Observed edges are added by the collector; this is a potential-route manifest,
  // not a claim that all routes are currently carrying traffic.
  const edges = nodes.slice(1).map((node) => ({
    id: `root-${node.serviceId}-health`,
    source: nodes[0].id,
    target: node.id,
    kind: "health",
    protocol: "http",
    evidence: ["index.js:wait_for_health"],
  }));
  const calls = [
    [0, 1, "handlers/auth.js"],
    [2, 1, "servers/fracto-asset-server/environment/registry_client.js"],
    [3, 1, "servers/fracto-tiles-server/handlers/handle_automation.js"],
    [4, 0, "servers/fracto-admin-server/handlers/server_configuration.js"],
    [4, 1, "servers/fracto-admin-server/handlers/users.js"],
    [
      4,
      2,
      "servers/fracto-admin-server/handlers/instrument_transfer_client.js",
    ],
    [4, 3, "servers/fracto-admin-server/handlers/mesh_sync.js"],
    [4, 6, "servers/fracto-admin-server/handlers/chat.js"],
    [5, 1, "servers/fracto-ui/scripts/component_documents_proxy.js"],
    [5, 2, "servers/fracto-ui/scripts/environment_catalog_proxy.js"],
    [5, 6, "servers/fracto-ui/scripts/component_planner_proxy.js"],
    [6, 1, "servers/fracto-ai-server/construction/client.js"],
    [6, 2, "servers/fracto-ai-server/construction/catalog.js"],
  ];
  for (const [source, target, evidence] of calls)
    edges.push({
      id: `${source}-${target}-application`,
      source: nodes[source].id,
      target: nodes[target].id,
      kind: "application",
      protocol: "http",
      evidence: [evidence],
    });
  for (const edge of edges)
    if (
      !nodes
        .find((n) => n.id === edge.source)
        .dependencies.includes(edge.target)
    )
      nodes.find((n) => n.id === edge.source).dependencies.push(edge.target);
  for (const endpoint of externalEndpoints.filter((e) => e.kind !== "external"))
    edges.push({
      id: endpoint.id,
      source: nodes[endpoint.kind === "tile_source" ? 3 : 4].id,
      target: endpoint.id,
      kind: "application",
      protocol: "http",
      evidence: [
        endpoint.kind === "tile_source"
          ? "sdk/FractoTileCache.js"
          : "servers/fracto-admin-server/handlers/mesh_sync_transport.js",
      ],
    });
  const owner = `${deploymentId}/fracto-tiles-server`;
  for (const [from, to] of [
    ["tile.lookup", "tile.memory"],
    ["tile.lookup", "tile.disk"],
    ["tile.lookup", "tile.source"],
    ["tile.lookup", "tile.fetch"],
    ["tile.fetch", "tile.cache"],
    ["tile.lookup", "mesh.build"],
    ["mesh.build", "mesh.validate"],
    ["mesh.validate", "mesh.publish"],
    ["mesh.publish", "mesh.commit"],
    ["mesh.commit", "mesh.share"],
    ["mesh.receive", "mesh.validate"],
  ])
    edges.push({
      id: `${from}-${to}`,
      source: `${owner}/${from}`,
      target: `${owner}/${to}`,
      kind: "resource_flow",
      ownerNodeId: owner,
      evidence: [
        "servers/fracto-tiles-server/terrain/",
        "sdk/FractoTileCache.js",
      ],
    });
  const topology = {
    schemaVersion: 1,
    deploymentId,
    nodes,
    externalEndpoints,
    activityStages,
    edges,
  };
  return {
    ...topology,
    topologyVersion: createHash("sha256")
      .update(JSON.stringify(topology))
      .digest("hex"),
  };
}
