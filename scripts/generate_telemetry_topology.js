import fs from "node:fs/promises";
import path from "node:path";
import { telemetry_topology } from "../utils/telemetry_topology.js";
const deploymentId = process.env.FRACTO_TELEMETRY_DEPLOYMENT_ID;
if (!/^[a-zA-Z][a-zA-Z0-9_.:-]{0,95}$/.test(deploymentId || ""))
  throw Error("Set a stable FRACTO_TELEMETRY_DEPLOYMENT_ID");
const topology = telemetry_topology();
const ids = new Set(
  [
    ...topology.nodes,
    ...topology.externalEndpoints,
    ...topology.activityStages,
  ].map((n) => n.id),
);
if (
  ids.size !==
  topology.nodes.length +
    topology.externalEndpoints.length +
    topology.activityStages.length
)
  throw Error("Duplicate topology ID");
for (const node of topology.nodes)
  if (
    !Number.isInteger(node.port) ||
    node.port < 1 ||
    node.port > 65535 ||
    node.dependencies.some((id) => !ids.has(id))
  )
    throw Error("Invalid node");
for (const edge of topology.edges)
  if (!ids.has(edge.source) || !ids.has(edge.target))
    throw Error("Unresolved edge");
const output = path.resolve(process.argv[2] || "docs/topology.json");
await fs.writeFile(output, JSON.stringify(topology, null, 2) + "\n");
console.log(
  `Generated ${topology.nodes.length} services, ${topology.activityStages.length} stages, ${topology.edges.length} edges`,
);
