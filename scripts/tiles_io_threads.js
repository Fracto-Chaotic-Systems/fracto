// The launcher runs before anything is installed, so no imports here. A test
// compares the default with the one on the configuration page.
const SERVICE_NAME_TILES = "fracto-tiles-server",
  DEFAULT_THREADS = "32";

// Node serves file reads, disk flushes, zlib and name lookups from one pool of
// threads, 4 unless told otherwise. A few slow flushes then hold up every read.
// The pool takes its size when a process starts, so it must be in the
// environment that the tiles server is launched with.
export function configure_tiles_io_threads(service_name, environment) {
  if (service_name !== SERVICE_NAME_TILES) return;
  environment.UV_THREADPOOL_SIZE =
    environment.FRACTO_TILES_IO_THREADS ||
    environment.UV_THREADPOOL_SIZE ||
    DEFAULT_THREADS;
  console.log(`${service_name}: ${environment.UV_THREADPOOL_SIZE} I/O threads`);
}
