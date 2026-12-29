import zlib from "zlib";
import {promisify} from "node:util";
const inflate = promisify(zlib.gunzip);
import path from "path";
import fs from "fs";
import { telemetry_https as https } from "./utils/TelemetryNodeHttp.js";
import { trace_activity, begin_activity, telemetry_context } from "./utils/TelemetryContext.js";
import {
   TILE_DATA_DIRECTORY,
   TILE_SOURCE_DIRECTORY,
   TILE_SOURCE_GENERATION,
   TILE_SOURCE_MODE,
} from './FractoTilePaths.js'
import {read_source_tile, tile_cache_identity} from './FractoTileSource.js'
import {color_shortcode} from "@fracto/sdk/utils/AnsiColors.js"

const SEPARATOR = path.sep;
const TILES_DIR = TILE_DATA_DIRECTORY;
console.log('TILES_DIR is', TILES_DIR);
if (TILE_SOURCE_MODE !== 'local' && !fs.existsSync(TILES_DIR)) {
   fs.mkdirSync(TILES_DIR, {recursive: true})
}
let CACHED_TILES = {}
const IN_FLIGHT_DOWNLOADS = new Map()
import { remote_tile_base_url } from "./utils/TileRemote.js";
const CACHE_STATS = {
   requests: 0,
   memory_hits: 0,
   disk_hits: 0,
   downloads: 0,
   readonly_downloads: 0,
   local_source_reads: 0,
   local_source_failures: 0,
   last_source_error: null,
   failures: 0,
   coalesced_requests: 0,
   evictions: 0,
   download_bytes: 0,
   download_duration_ms: 0,
   last_download_at: null,
}
const cache_identity = short_code => tile_cache_identity(
   TILE_SOURCE_MODE,
   TILE_SOURCE_GENERATION,
   short_code,
)
// Local-source deployments can cheaply reread authoritative files, so keep
// their decoded working set substantially smaller than the remote cache.
const CACHE_POLICY = TILE_SOURCE_MODE === 'local'
   ? {min: 100, max: 250, idle_timeout_ms: 30 * 1000, quick_idle_timeout_ms: 15 * 1000}
   : {min: 750, max: 1250, idle_timeout_ms: 2 * 60 * 1000, quick_idle_timeout_ms: 60 * 1000}
const MIN_FREE_BYTES = Number(process.env.FRACTO_TILE_MIN_FREE_BYTES || 1024 ** 3)
const CACHE_READ_ONLY = process.env.FRACTO_TILE_CACHE_READ_ONLY === 'true'

const remote_tile_url = async remote_filepath => `${remote_tile_base_url()}/${remote_filepath}`;

if (!Number.isFinite(MIN_FREE_BYTES) || MIN_FREE_BYTES < 0) {
   throw new Error('FRACTO_TILE_MIN_FREE_BYTES must be a non-negative number')
}

const assert_cache_capacity = () => {
   const stats = fs.statfsSync(TILES_DIR)
   const free_bytes = stats.bavail * stats.bsize
   if (free_bytes < MIN_FREE_BYTES) {
      throw new Error(
         `Tile cache has ${free_bytes} free bytes; ${MIN_FREE_BYTES} are required`,
      )
   }
}

const tile_directory = short_code => {
   const pieces = short_code.match(/.{1,4}/g);
   const last_piece = pieces[pieces.length - 1];
   if (last_piece.length < 4) {
      pieces.pop()
   }
   const joined_pieces = pieces.join(SEPARATOR)
   return joined_pieces.length
      ? `${TILES_DIR}${SEPARATOR}${joined_pieces}`
      : TILES_DIR
}

const dir_from_short_code = (short_code) => {
   const level_dir = tile_directory(short_code)
   if (!CACHE_READ_ONLY && !fs.existsSync(level_dir)) {
      fs.mkdirSync(level_dir, {recursive: true})
   }
   // console.log(`${short_code}: ${level_dir}`)
   return level_dir;
}

const https_get = async (remote_filepath, localSavePath) => {
   const remoteGzUrl = await remote_tile_url(remote_filepath)
   return new Promise((resolve, reject) => {
      const cache_span = begin_activity("tile.cache")
      const temporaryPath = `${localSavePath}.tmp-${process.pid}-${Date.now()}`
      const fileStream = fs.createWriteStream(temporaryPath, {flags: 'wx'});
      https.get(remoteGzUrl, {signal: AbortSignal.timeout(120000)}, (response) => {
         if (response.statusCode !== 200) {
            cache_span.error(Error(), {code: "http_error",status: response.statusCode})
            cache_span.end("failed")
            response.resume()
            fileStream.destroy()
            fs.rmSync(temporaryPath, {force: true})
            reject(new Error(`Tile download returned HTTP ${response.statusCode}`))
            return
         }
         response.pipe(fileStream);
         fileStream.on('finish', async () => {
            fileStream.close();
            try {
               const gzippedData = await fs.promises.readFile(temporaryPath)
               const decompressedData = await inflate(gzippedData)
               await fs.promises.rename(temporaryPath, localSavePath)
               cache_span.end("completed", {bytes: gzippedData.length})
               resolve({gzippedData, decompressedData})
            } catch (error) {
               cache_span.error(error)
               cache_span.end("failed")
               fs.rmSync(temporaryPath, {force: true})
               reject(error)
            }
         });
         fileStream.on('error', (err) => {
            cache_span.error(err)
            cache_span.end("failed")
            console.error('Error writing to file:', err);
            fs.rmSync(temporaryPath, {force: true})
            reject(err)
         });
      }).on('error', (err) => {
         cache_span.error(err)
         cache_span.end("failed")
         console.error('Error downloading file:', err);
         fileStream.destroy()
         fs.rmSync(temporaryPath, {force: true})
         reject(err)
      });
   })
}

const https_load = async remote_filepath => {
   const remoteGzUrl = await remote_tile_url(remote_filepath)
   return new Promise((resolve, reject) => {
      https.get(remoteGzUrl, {signal: AbortSignal.timeout(120000)}, (response) => {
         if (response.statusCode !== 200) {
            response.resume()
            reject(new Error(`Tile download returned HTTP ${response.statusCode}`))
            return
         }
         const chunks = []
         response.on('data', chunk => chunks.push(chunk))
         response.on('end', () => resolve(Buffer.concat(chunks)))
         response.on('error', reject)
      }).on('error', reject)
   })
}

const store_tile = async (short_code, coded_dir, measure) => trace_activity("tile.fetch", async span => {
   try {
      const download_started = Date.now()
      const level = short_code.length
      const naught = level < 10 ? '0' : ''
      const level_dirname = `L${naught}${level}`
      const localSavePath = `${coded_dir}${SEPARATOR}${short_code}.gz`
      const remote_filepath = `${level_dirname}/${short_code}.gz`
      let gzippedData, decompressedData
      if (CACHE_READ_ONLY) {
         CACHE_STATS.readonly_downloads++
         gzippedData = await https_load(remote_filepath)
      } else {
         assert_cache_capacity()
         const loaded = await https_get(remote_filepath, localSavePath)
         gzippedData = loaded.gzippedData
         decompressedData = loaded.decompressedData
      }
      measure?.("fetch_ms", Date.now() - download_started)
      const decodeStarted = performance.now()
      decompressedData ??= await inflate(gzippedData)
      const jsonString = decompressedData.toString('utf8');
      CACHE_STATS.downloads++
      CACHE_STATS.download_bytes += gzippedData.length
      CACHE_STATS.download_duration_ms += Date.now() - download_started
      CACHE_STATS.last_download_at = new Date().toISOString()
      console.log(`fetched: ${color_shortcode(short_code)}`);
      const decoded = JSON.parse(jsonString)
      measure?.("decode_ms", performance.now() - decodeStarted)
      return decoded
   } catch (e) {
      span.error(e)
      span.end("failed")
      CACHE_STATS.failures++
      console.error(`store_tile error ${color_shortcode(short_code)}`, e.message)
      return false;
   }
})

const load_tile = async (short_code, coded_dir, measure) => trace_activity("tile.disk", async span => {
   try {
      const localSavePath = `${coded_dir}${SEPARATOR}${short_code}.gz`
      const readStarted = performance.now()
      let gzippedData
      try {
         gzippedData = await fs.promises.readFile(localSavePath)
      } catch (error) {
         if (error.code !== "ENOENT") throw error
         span.end("skipped", {reason: "cache_miss"})
         return false
      }
      const decodeStarted = performance.now()
      measure?.("disk_read_ms", decodeStarted - readStarted)
      const decompressedData = await inflate(gzippedData)
      const jsonString = decompressedData.toString('utf8');
      CACHE_STATS.disk_hits++
      console.log(`loaded: ${color_shortcode(short_code)}`);
      const decoded = JSON.parse(jsonString)
      measure?.("decode_ms", performance.now() - decodeStarted)
      return decoded
   } catch (e) {
      span.error(e)
      span.end("failed")
      CACHE_STATS.failures++
      console.error(`load_tile error ${color_shortcode(short_code)}`, e.message)
      return false;
   }
})

export class FractoTileCache {

   static error_count = 0;

   static get_tile = (short_code, measure) => trace_activity("tile.lookup", async span => {
      const result = await FractoTileCache.get_tile_observed(short_code, typeof measure === "function" ? measure : undefined)
      if (!result) {span.error(Error(), {code: "tile_unavailable"}); span.end("failed")}
      return result
   })

   static get_tile_observed = async (short_code, measure) => {
      CACHE_STATS.requests++
      const identity = cache_identity(short_code)
      if (CACHED_TILES[identity]) {
         CACHE_STATS.memory_hits++
         CACHED_TILES[identity].last_access = Date.now()
         CACHED_TILES[identity].access_count++
         return trace_activity("tile.memory", () => CACHED_TILES[identity].uncompressed);
      }
      if (TILE_SOURCE_MODE !== 'local' && FractoTileCache.error_count > 100) {
         return null;
      }
      if (IN_FLIGHT_DOWNLOADS.has(identity)) {
         CACHE_STATS.coalesced_requests++
         const link = begin_activity("tile.lookup.waiter")
         link.link(IN_FLIGHT_DOWNLOADS.get(identity).telemetryContext)
         IN_FLIGHT_DOWNLOADS.get(identity).then(result => link.end(result ? "completed" : "failed"), error => {link.error(error); link.end("failed")})
         return IN_FLIGHT_DOWNLOADS.get(identity)
      }
      const load_or_download = (async () => {
         if (TILE_SOURCE_MODE === 'local') {
            try {
               const tile = trace_activity("tile.source", () => read_source_tile(TILE_SOURCE_DIRECTORY, short_code))
               CACHED_TILES[identity] = {
                  uncompressed: tile,
                  last_access: Date.now(),
                  access_count: 1,
               }
               CACHE_STATS.local_source_reads++
               return tile
            } catch (e) {
               CACHE_STATS.failures++
               CACHE_STATS.local_source_failures++
               CACHE_STATS.last_source_error = {
                  code: e.code || 'TILE_SOURCE_READ_FAILED',
                  kind: e.kind || 'read_failed',
                  short_code,
                  timestamp: new Date().toISOString(),
               }
               console.error(`local source tile read failed ${color_shortcode(short_code)} (${CACHE_STATS.last_source_error.code})`)
               throw e
            }
         }
         const coded_dir = dir_from_short_code(short_code)
         try {
            let tile = await load_tile(short_code, coded_dir, measure)
            if (tile) {
               CACHED_TILES[identity] = {
                  uncompressed: tile,
                  last_access: Date.now(),
                  access_count: 1,
               }
               // console.log('loaded tile length', tile.length);
               return tile
            }
            tile = await store_tile(short_code, coded_dir, measure)
            if (tile) {
               CACHED_TILES[identity] = {
                  uncompressed: tile,
                  last_access: Date.now(),
                  access_count: 1,
               }
               // console.log('fetched tile length', tile.length);
               return tile
            }
         } catch (e) {
            CACHE_STATS.failures++
            console.error(`get_tile error ${color_shortcode(short_code)}`, e.message)
            FractoTileCache.error_count++
            return null
         }
      })()
      IN_FLIGHT_DOWNLOADS.set(identity, load_or_download)
      load_or_download.telemetryContext = telemetry_context()
      try {
         return await load_or_download
      } finally {
         IN_FLIGHT_DOWNLOADS.delete(identity)
      }
   }

   /** The compressed file of a tile as it is stored, or null where there is none to
    * pass on. Nothing is checked: the receiver must compare it with a known digest. */
   static get_tile_bytes = async (short_code, measure) => {
      if (TILE_SOURCE_MODE === 'local') return null
      const file = `${tile_directory(short_code)}${SEPARATOR}${short_code}.gz`
      const read = async () => {
         const started = performance.now()
         try {
            const bytes = await fs.promises.readFile(file)
            measure?.("disk_read_ms", performance.now() - started)
            return bytes
         } catch (error) {
            if (error.code !== "ENOENT") throw error
            return null
         }
      }
      const stored = await read()
      if (stored) {
         CACHE_STATS.requests++
         CACHE_STATS.disk_hits++
         return stored
      }
      // Evicted from the disk: fetch and store it the ordinary way, once.
      const loaded = await FractoTileCache.get_tile(short_code, measure)
      FractoTileCache.release_tile(short_code)
      return loaded ? read() : null
   }

   /** Release a decoded tile when a one-pass worker no longer needs it. */
   static release_tile(short_code) {
      const identity = cache_identity(short_code)
      if (!CACHED_TILES[identity]) return false
      delete CACHED_TILES[identity]
      CACHE_STATS.evictions++
      trace_activity("tile.evict", () => undefined, {itemCount:1,reason:"memory_release"})
      return true
   }

   static trim_cache(extra_ms = 0) {
      const short_codes = Object.keys(CACHED_TILES)
      if (short_codes.length < CACHE_POLICY.min) {
         return;
      }
      const timeout = short_codes.length > CACHE_POLICY.max
         ? CACHE_POLICY.quick_idle_timeout_ms
         : CACHE_POLICY.idle_timeout_ms
      let delete_count = 0
      short_codes.forEach((short_code) => {
         if (CACHED_TILES[short_code].last_access < Date.now() - timeout + extra_ms) {
            // console.log(`deleting ${short_code} from cache`)
            delete_count++
            CACHE_STATS.evictions++
            delete CACHED_TILES[short_code]
         }
      })
      if (delete_count) trace_activity("tile.evict", () => undefined, {itemCount:delete_count,reason:"memory_trim"})
      if (delete_count > 1) {
         console.log(`trim_cache deleted: ${delete_count} from ${short_codes.length}`)
      }
   }

   static get_stats = () => ({
      ...CACHE_STATS,
      source_mode: TILE_SOURCE_MODE,
      source_generation: TILE_SOURCE_MODE === 'local' ? TILE_SOURCE_GENERATION : null,
      in_memory: Object.keys(CACHED_TILES).length,
      in_flight: IN_FLIGHT_DOWNLOADS.size,
      error_count: FractoTileCache.error_count,
      read_only: TILE_SOURCE_MODE === 'local' || CACHE_READ_ONLY,
      limits: {
         min: CACHE_POLICY.min,
         max: CACHE_POLICY.max,
         idle_timeout_ms: CACHE_POLICY.idle_timeout_ms,
         quick_idle_timeout_ms: CACHE_POLICY.quick_idle_timeout_ms,
      },
   })
}

export default FractoTileCache
