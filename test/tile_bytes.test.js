import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import {after, test} from 'node:test'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fracto-tile-bytes-'))
after(() => fs.rmSync(root, {recursive: true, force: true}))
Object.assign(process.env, {
   FRACTO_TILE_DATA_DIR: root,
   FRACTO_TILE_SOURCE_MODE: 'remote-cache',
   FRACTO_TILE_CACHE_READ_ONLY: 'true',
})
const {FractoTileCache} = await import('@fracto/sdk/FractoTileCache.js')

test('gives the stored file of a tile as it is, without reading its numbers', async () => {
   const directory = path.join(root, '0123')
   fs.mkdirSync(directory)
   const stored = zlib.gzipSync('not even a tile')
   fs.writeFileSync(path.join(directory, '012301.gz'), stored)
   const measured = []
   const bytes = await FractoTileCache.get_tile_bytes('012301', name => measured.push(name))
   assert.deepEqual(bytes, stored)
   assert.deepEqual(measured, ['disk_read_ms'])
})
