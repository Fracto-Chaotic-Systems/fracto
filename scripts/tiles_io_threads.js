import { SERVICE_NAME_TILES } from "../constants.js";
import { CONFIGURATION_DEFINITIONS } from "@fracto/sdk/utils/ServerConfiguration.js";

// Node serves file reads, disk flushes, zlib and name lookups from one pool of
// threads, 4 unless told otherwise. A few slow flushes then hold up every read.
// The pool takes its size when a process starts, so it must be in the
// environment that the tiles server is launched with.
export function configure_tiles_io_threads(service_name, environment) {
  if (service_name !== SERVICE_NAME_TILES) return;
  environment.UV_THREADPOOL_SIZE =
    environment.FRACTO_TILES_IO_THREADS ||
    environment.UV_THREADPOOL_SIZE ||
    CONFIGURATION_DEFINITIONS.FRACTO_TILES_IO_THREADS.default;
  console.log(`${service_name}: ${environment.UV_THREADPOOL_SIZE} I/O threads`);
}
