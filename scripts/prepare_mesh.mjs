// Standalone Node 22 helper. Run from the Fracto checkout, including when copied to %TEMP%.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'

const lab = ['10.0.0.98', '10.0.0.182']
const dev = '10.0.0.194'
const hosts = [...lab, dev]
const v1 = '6dc74a0dea24f3b04e50e984402c821f'
const gib = 1024 ** 3
const check = (ok, reason) => { if (!ok) throw Error(reason) }
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {flag: 'wx', mode: 0o600})
async function hashFile(file) {
   const hash = createHash('sha256')
   for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
   return hash.digest('hex')
}

function docker(...args) {
   return execFileSync('docker', args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true}).trim()
}

function installation(offline) {
   const addresses = Object.values(os.networkInterfaces()).flat().map(i => i.address).filter(ip => hosts.includes(ip))
   check(addresses.length === 1, 'Expected exactly one lab network address')
   const host = addresses[0], development = host === dev
   const endpoint = process.env.DOCKER_HOST || docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}')
   check(/^(npipe|unix):/.test(endpoint) && !process.env.DOCKER_CONTEXT, 'Use a local Docker context without overrides')
   const managed = !development && fs.existsSync('.fracto-production.json')
   const current = managed && read('.fracto-production.json').current
   const service = development ? 'fracto-dev' : 'fracto'
   const id = managed ? current.container_id : docker('compose', '-f', 'compose.yaml',
      ...(development ? ['-f', 'compose.dev.yaml'] : []), 'ps', '-a', '--no-trunc', '-q', service)
   check(/^[a-f0-9]{64}$/.test(id), 'Expected one installed container')
   const [c] = JSON.parse(docker('container', 'inspect', id))
   check(c.Id === id && /^sha256:[a-f0-9]{64}$/.test(c.Image) && (managed
      ? c.Name === '/' + current.name && c.Image === current.image_id
      : c.Config.Labels['com.docker.compose.service'] === service), 'Unexpected container identity')
   check(offline ? c.State.Status === 'exited' : c.State.Status === 'running', offline
      ? 'Backup requires an already stopped installation' : 'Survey requires a running installation')
   const env = Object.fromEntries(c.Config.Env.map(x => [x.split('=')[0], x.slice(x.indexOf('=') + 1)]))
   check((env.FRACTO_TILE_SOURCE_GENERATION || 'remote-default') === 'remote-default' &&
      (env.FRACTO_TILE_SOURCE_MODE || 'remote-cache') === 'remote-cache' &&
      !env.FRACTO_TILE_INDEX_GENERATION_DIR, 'Only default lab generation and remote-cache layout are supported')
   const volumes = {}
   for (const [key, variable] of [['tiles','TILE_DATA'], ['index','TILE_INDEX'], ['configuration','CONFIGURATION']]) {
      const dest = '/var/lib/fracto/' + key
      check((env['FRACTO_' + variable + '_DIR'] || dest) === dest, 'Unexpected storage directory')
      const mount = c.Mounts.find(m => m.Destination === dest)
      check(mount?.Type === 'volume' && /^[\w.-]+$/.test(mount.Name) &&
         !c.Mounts.some(m => m.Destination.startsWith(dest + '/')), 'Unsupported mount ' + dest)
      volumes[key] = mount.Name
   }
   return {host, id, image: c.Image, volumes, minimum: Number(env.FRACTO_TILE_MIN_FREE_BYTES || gib)}
}

export {installation, offline, loadSurvey, hashFile, live, survey}

async function live(host) {
   const get = async (port, route) => {
      const response = await fetch('http://127.0.0.1:' + ((host === dev ? 3100 : 3000) + port) + '/' + route,
         {headers: {Connection:'close'}, redirect: 'error', signal: AbortSignal.timeout(15000)})
      check(response.ok, route + ' HTTP ' + response.status)
      return response.json()
   }
   const health = await get(1, 'readyz')
   const inventory = await get(4, 'mesh_inventory')
   const p = await get(4, 'mesh-production')
   check(health.status === 'ready' && inventory.namespace === v1 && p.enabled && p.queue, 'Expected healthy v1 mesh owner')
   const revisions = Object.fromEntries(Object.entries(health.build_info.repositories).map(([key, r]) =>
      [key, {revision: r.revision, dirty: r.dirty, branch: r.branch}]))
   return {startup: health.startup_id, revisions, inventory, levels: p.assigned_levels, hold: p.assignment_pending,
      job: !!p.job, workers: p.workers, paused: p.queue.paused, targets: p.queue.targets,
      discovery: !!(p.queue.run || p.queue.counting || p.queue.scanning)}
}

// Sent over stdin to the installed image. Never launch an inventory owner.
function inspectStore(restored) {
   const fs = require('node:fs'), crypto = require('node:crypto')
   const {execFileSync} = require('node:child_process')
   const {DatabaseSync} = require('node:sqlite')
   const root = '/source/tiles/meshes', index = '/source/index'
   const generation = fs.readFileSync(index + '/CURRENT', 'utf8').trim()
   if (!/^[A-Za-z0-9_-][\w.-]*$/.test(generation) || fs.existsSync(index + '/REFRESH.lock') ||
      !fs.existsSync(index + '/generations/' + generation + '/COMPLETE')) throw Error('Unstable index')
   const hash = crypto.createHash('sha256')
   const indexed = index + '/generations/' + generation + '/cache/indexed'
   const caches = fs.readdirSync(indexed).filter(x => /^[a-f0-9]{64}$/.test(x))
   if (caches.length !== 1) throw Error('Expected one compiled cache in the selected generation')
   const cache = indexed + '/' + caches[0]
   const metadata = JSON.parse(fs.readFileSync(cache+'/metadata.json'))
   const levels = {}, roots = []
   let tiles = 0
   for (let i=0; i<metadata.packet_count; i++) {
      const file = cache + '/' + String(i).padStart(4,'0') + '.bin'
      const packet = require('node:v8').deserialize(fs.readFileSync(file))
      const level = packet.level
      if (!Number.isInteger(level) || level < 2 || level > 34) throw Error('Unexpected index level')
      const codes = []
      for (const col of packet.columns) for (const tile of col.tiles) {
         if (tile.short_code.length !== level || !/^[0-3]+$/.test(tile.short_code)) throw Error('Invalid indexed code')
         codes.push(tile.short_code)
      }
      if (level === 3) roots.push(...codes)
      hash.update(codes.join('\n')+'\n')
      levels[level] = (levels[level] || 0) + codes.length
      tiles += codes.length
   }
   if (!tiles || tiles !== metadata.tile_count) throw Error('Index tile counts disagree')
   const index_sha256 = hash.digest('hex')
   const file = '/report/audit.json'
   const fd = fs.openSync(file, 'wx')
   try {
      execFileSync(process.execPath, ['scripts/audit_mesh_inventory.mjs', root, 'remote-default'],
         {stdio: ['ignore', fd, 'inherit']})
   } finally { fs.closeSync(fd) }
   const {summary, records} = JSON.parse(fs.readFileSync(file, 'utf8'))
   if (summary.layout !== 'shortcode') throw Error('Unexpected mesh layout')
   const db = new DatabaseSync(root + '/inventory.sqlite', {readOnly: true})
   db.exec('PRAGMA temp_store=MEMORY; PRAGMA query_only=ON; BEGIN')
   const get = (c, k) => JSON.parse(db.prepare('SELECT value FROM inventory_values WHERE collection=? AND key=?').get(c,k)?.value ?? 'null')
   const policy = get('mesh-production-settings', 'policy-v1')
   const settings = db.prepare("SELECT key,value FROM inventory_values WHERE collection='replication-settings'").all().map(row => {
      const {enabled,direction} = JSON.parse(row.value)
      return {peer: new URL(row.key).host, enabled, direction}
   })
   const storage = {}
   for (const key of ['tiles/meshes','index','configuration']) {
      const dir = '/source/' + key
      const stat = fs.statfsSync(dir)
      storage[key] = {bytes: Number(execFileSync('du', ['-sb', dir], {encoding:'utf8'}).split('\t')[0]),
         free: stat.bavail * stat.bsize, freeInodes: stat.ffree}
   }
   const state = {
      generation, index_sha256, indexed: levels, roots,
      meshMetadata: fs.readdirSync(root).filter(name=>/^inventory\.sqlite($|-wal$|-shm$)|^\.fracto-mesh-store\.json$/.test(name))
         .reduce((sum,name)=>sum+fs.statSync(root+'/'+name).size,0), storage, settings, levels: policy?.levels, group: policy?.group_id, server: policy?.server_id,
      operation: !!policy?.operation_id, targets: get('mesh-targets',summary.namespace),
      running: db.prepare("SELECT count(*) n FROM inventory_values WHERE collection='production-jobs' AND json_extract(value,'$.status')='running'").get().n,
      outbox: db.prepare('SELECT state,count(*) n,count(lease) leases FROM mesh_outbox GROUP BY state').all(),
      integrity: db.prepare(restored ? 'PRAGMA integrity_check' : 'PRAGMA quick_check').all().map(r => Object.values(r)[0]),
      epoch: get('meta','epoch'), revision: get('meta','revision'),
   }
   db.close()
   if (generation !== fs.readFileSync(index + '/CURRENT','utf8').trim() || fs.existsSync(index + '/REFRESH.lock'))
      throw Error('Index changed during audit')
   if (restored) {
      const config = new DatabaseSync('/source/configuration/configuration.sqlite', {readOnly:true})
      if (config.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw Error('Configuration SQLite integrity failed')
      config.close()
      if (restored === 'full') for (const r of records) {
         if (!/^[0-3]{2,34}$/.test(r.code)) throw Error('Invalid inventory code')
         const filename = [root, ...(r.code.match(/.{4}/g) || []), r.code + '.gz'].join('/')
         const bytes = fs.readFileSync(filename)
         if (bytes.length !== r.bytes || crypto.createHash('sha256').update(bytes).digest('hex') !== r.sha256)
            throw Error('Restored checksum mismatch: ' + r.code)
      }
      state.verified = restored === 'full' ? records.length : 0
   }
   console.log(JSON.stringify(state))
}

function mounts(info) {
   return Object.entries(info.volumes).flatMap(([key,name]) => ['--mount',
      'type=volume,src=' + name + ',dst=/source/' + key + ',readonly,volume-nocopy'])
}
export function outputMount(directory, readOnly = false) {
   // Docker Desktop requires an absolute host path even when called from M3.
   const dir = path.resolve(directory)
   check(!dir.includes(','), 'Choose a directory without commas')
   return ['--mount', 'type=bind,src=' + dir + ',dst=/report' + (readOnly ? ',readonly' : '')]
}
export function audit(info, dir, restoredVolume, mode = 'full') {
   const source = restoredVolume ? ['--mount','type=volume,src=' + restoredVolume + ',dst=/source,volume-nocopy'] : mounts(info)
   const result = execFileSync('docker', ['run','--rm','-i','--network=none','--pull=never','--read-only',
      '--no-healthcheck', ...source, ...outputMount(dir), '--entrypoint','node',info.image,'--input-type=commonjs','-'],
      {encoding:'utf8', input:'(' + inspectStore.toString() + ')(' + JSON.stringify(restoredVolume ? mode : false) + ')', stdio:['pipe','pipe','inherit']})
   return JSON.parse(result.trim())
}

export function auditIssues(report, snapshot) {
   const {state, before, after} = report, s = snapshot.summary, issues = []
   if (!isDeepStrictEqual(before, after)) issues.push('live state changed during survey')
   if (s.namespace !== v1 || s.layout !== 'shortcode' || !s.total || s.total !== snapshot.records.length ||
      s.meta.epoch !== state.epoch || s.meta.revision !== state.revision ||
      state.epoch !== before.inventory.inventory_epoch || state.revision !== before.inventory.revision ||
      s.total !== before.inventory.total || s.bytes !== before.inventory.compressed_bytes)
      issues.push('inventory identity/count mismatch')
   if (!isDeepStrictEqual(state.integrity, ['ok'])) issues.push('SQLite quick_check failed')
   if (s.pending.length || s.missing.length || s.unindexed.length || s.samples.some(x => x.error))
      issues.push('pending intents, disk discrepancies or sample errors')
   if (!state.server || !state.group || !/^[a-f0-9]{64}$/.test(state.index_sha256)) issues.push('missing member or index identity')
   if (before.inventory.invalid) issues.push('invalid records')
   if (!isDeepStrictEqual(state.levels, before.levels) || state.operation || before.hold) issues.push('assignment mismatch or hold')
   if (state.running || before.job || before.workers.active || before.workers.waiting || before.discovery)
      issues.push('production or discovery active')
   if (!before.paused) issues.push('discovery not paused')
   if (before.paused && (!state.targets?.paused || !isDeepStrictEqual(before.targets,state.targets.targets)))
      issues.push('persisted targets differ')
   if (state.settings.some(s => s.enabled)) issues.push('sharing enabled')
   if (state.outbox.some(o => o.leases || o.state !== 'delivered')) issues.push('unsettled outbox')
   return issues
}

async function survey(directory, {flight = false} = {}) {
   const info = installation(false)
   const before = await live(info.host)
   fs.mkdirSync(directory)
   const state = audit(info, directory)
   const after = await live(info.host)
   check(isDeepStrictEqual(info, installation(false)), 'Installation changed')
   const file = path.join(directory,'audit.json')
   const snapshot = read(file)
   const report = {schema: 1, time: new Date().toISOString(), info, before, after, state, audit_sha256: await hashFile(file)}
   if (lab.includes(info.host) && fs.existsSync('tmp')) {
      const prefix = 'mesh-result-' + info.host + '-'
      const latest = fs.readdirSync('tmp').filter(x => x.startsWith(prefix) && x.endsWith('.json')).sort().at(-1)
      if (latest) {
         const q = read(path.join('tmp',latest))
         if (qualified(q,info)) report.qualification = q
      }
      if (!report.qualification) console.warn('Keep the matching qualification JSON in tmp or rerun qualify-mesh.mjs.')
   }
   report.issues = auditIssues(report, snapshot)
   const assignedCount = state.levels.reduce((n,l)=>n+(state.indexed[l] || 0),0)
   report.planning = budget(report,flight ? state.indexed[3] : assignedCount,0)
   report.planning.allMembersThrough13 = budget(report,Object.entries(state.indexed)
      .reduce((n,[level,count])=>n+(Number(level)<=13 ? count : 0),0),0).migration
   report.missingSources = snapshot.records.filter(r=>!r.source_present).length
   write(path.join(directory,'survey.json'), report)
   console.log(JSON.stringify({directory,host:info.host,storage:state.storage,levels:state.levels,
      outbox:state.outbox,planning:report.planning,missingSources:report.missingSources,issues:report.issues,inventory:before.inventory.total,missing:snapshot.summary.missing.length,
      unindexed:snapshot.summary.unindexed.length,sampleErrors:snapshot.summary.samples.filter(x=>x.error).length},null,2))
   if (!flight) console.log('Survey only. No freeze, backup or v2 activation performed.')
}

const portable = {
   '003': ['57839136931f8ce1c1615ee7d25a7edd9cf9263dddb032499b4e309c1565f099',
      '095ead668c13a9f50d2c8745f2617a91c1a0bc90e570e93a89233df5b8b863ba',203484],
   '023': ['00c8be2ed7ea005604d8672caeee64303cee1edb8891c05e351bc09892abda13',
      'f8b296c379073e39f5666a037ca64fd1f2dbf38ea5727451c3ad00dbef2a66b1',202395],
}
export function qualified(q, info) {
   return q?.host === info.host && q.image === info.image && q.reference === false && q.passed === true &&
      q.fixture_sha256 === '1a4564b7111b2c15797b072f5d996f92af5e1ba09ba2eff9f6529f7d01fbad33' &&
      q.runs?.length === 2 && q.runs.every(run => run.passed && run.rows.length === 2 &&
         Object.entries(portable).every(([code,[raw,gz,n]]) => run.rows.some(row =>
            row.code === code && row.raw_sha256 === raw && row.gzip_sha256 === gz &&
            row.gzip_bytes === n && row.header === '1f8b08000000000000ff' && row.node && row.zlib)))
}

export function budget(report, count, sourceGrowth, extra = 0, full = false) {
   const storage = report.state.storage
   const reserve = Math.max(gib, report.info.minimum)
   check(Number.isSafeInteger(count) && count >= 0, 'Invalid tile count')
   const snapshot = storage.index.bytes + storage.configuration.bytes +
      (full ? storage['tiles/meshes'].bytes : report.state.meshMetadata)
   // Allow 5% for tar headers and filesystem allocation, never under 1 GiB.
   const copy = snapshot + Math.max(gib, Math.ceil(snapshot * 0.05))
   const free = storage['tiles/meshes'].free
   const retained = full ? report.before.inventory.compressed_bytes : 0
   const candidate = count * 1250000
   const temporary = 2 * gib
   const migration = retained + candidate + temporary + sourceGrowth + reserve + extra
   for (const n of [copy, free, reserve, migration, extra, sourceGrowth, count])
      check(Number.isSafeInteger(n) && n >= 0, 'Invalid capacity inputs')
   return {count,free,copy,reserve,retained,candidate,temporary,sourceGrowth,extra,migration,
      restoreFits: free >= copy + reserve, migrationFits: free >= migration}
}

async function loadSurvey(dir) {
   const report = read(path.join(dir,'survey.json'))
   const file = path.join(dir,'audit.json')
   check(report.schema === 1 && report.audit_sha256 === await hashFile(file), 'Bad survey or disk report checksum')
   const snapshot = read(file)
   return {report, snapshot, issues:auditIssues(report,snapshot)}
}

export function reconcile(sets, emit) {
   const members = new Map(), owners = new Map(), copies = new Map(), holds = []
   const advisory = []
   const counts = {codes:0,unique:0,uniqueNonOwner:0,unassigned:0,ownerMissing:0,different:0}
   for (const {report, snapshot, issues} of sets) {
      const {info, state, before} = report
      const host = info.host
      check(hosts.includes(host) && !members.has(host), 'Duplicate or unknown host')
      members.set(host,report)
      for (const issue of issues) holds.push(host + ': ' + issue)
      if (lab.includes(host) && !qualified(report.qualification,info)) holds.push(host + ': missing or mismatched qualification')
      for (const level of state.levels) {
         if (owners.has(level)) holds.push('Competing owners for level ' + level)
         else owners.set(level, host)
      }
      const seen = new Set()
      for (const r of snapshot.records) {
         check(/^[0-3]{2,34}$/.test(r.code) && r.level === r.code.length && !seen.has(r.code), 'Duplicate or invalid code')
         seen.add(r.code)
         if (!copies.has(r.code)) copies.set(r.code, [])
         copies.get(r.code).push({host,sha256:r.sha256,status:r.status,receipt:r.receipt,source:r.source_present})
      }
      if (before.inventory.stale) advisory.push(host + ': isolate stale v1 originals')
   }
   check(members.size === hosts.length, 'Supply one survey for each of .98, .182 and .194')
   for (const field of ['generation','index_sha256','group']) {
      if (new Set(sets.map(x => x.report.state[field])).size !== 1) holds.push('Different ' + field)
   }
   if (new Set(sets.map(x=>x.report.state.server)).size !== hosts.length) holds.push('Duplicate server identity')
   const expected = members.get(lab[0]).before.revisions
   if (Object.keys(expected).length !== 7 || Object.values(expected).some(r => r.dirty || r.branch !== 'main' || !/^[a-f0-9]{40}$/.test(r.revision)))
      holds.push('Unexpected release metadata')
   for (const [host, member] of members)
      if (!isDeepStrictEqual(member.before.revisions, expected)) holds.push(host + ': running revisions differ')
   for (const [code, rows] of copies) {
      const owner = owners.get(code.length) ?? null
      const different = new Set(rows.map(r=>r.sha256)).size > 1
      const ownerMissing = !!owner && !rows.some(r=>r.host === owner)
      counts.codes++
      if (!owner) counts.unassigned++
      if (ownerMissing) counts.ownerMissing++
      if (different) counts.different++
      if (rows.length === 1) {
         counts.unique++
         if (!owner || ownerMissing) counts.uniqueNonOwner++
      }
      if (different || !owner || ownerMissing || rows.length === 1)
         emit({code,owner,ownerMissing,different,unique:rows.length===1,copies:rows})
   }
   for (const [host,r] of members) {
      if (!r.planning?.migrationFits || !r.planning?.restoreFits) holds.push(host + ': capacity review required')
      if (r.missingSources) advisory.push(host + ': some old meshes have no local numerical source')
   }
   if (counts.unassigned || counts.ownerMissing || counts.different) advisory.push('Legacy exceptions listed. Do not import v1 copies into the new store.')
   const missingOwners = Array.from({length:11},(_,i)=>i+3).filter(level=>!owners.has(level))
   if (missingOwners.length) holds.push('Plan owners for levels ' + missingOwners.join(', '))
   const roots = members.get(dev).state.roots
   const missingRoots = Array.from({length:32},(_,i)=>i.toString(4).padStart(3,'0')).filter(code=>!roots.includes(code))
   return {owners:Object.fromEntries(owners),counts,missingRoots,advisory,holds}
}

async function compare(output, dirs) {
   const sets = []
   for (const dir of dirs) sets.push(await loadSurvey(dir))
   fs.mkdirSync(output)
   const file = fs.openSync(path.join(output,'exceptions.ndjson'),'wx')
   let result, buffer = ''
   try {
      result = reconcile(sets, row => {
         buffer += JSON.stringify(row) + '\n'
         if (buffer.length > 1048576) { fs.writeFileSync(file,buffer); buffer = '' }
      })
      fs.writeFileSync(file,buffer)
   } finally { fs.closeSync(file) }
   result.surveys = sets.map(({report}) => ({host:report.info.host,time:report.time,audit:report.audit_sha256}))
   write(path.join(output,'comparison.json'),result)
   console.log(JSON.stringify(result,null,2))
   console.log('Inventory comparison only. Never authorizes cutover.')
   if (result.holds.length) process.exitCode = 2
}

function offline(info) {
   check(isDeepStrictEqual(info, installation(true)), 'Installed container or volumes changed since survey')
   for (const volume of Object.values(info.volumes))
      check(!docker('ps','--filter','volume='+volume,'--format','{{.ID}}'), 'Running container still mounts ' + volume)
}

export function verifyRestore(original, restored, state, full) {
   const s = restored.summary
   check(state.verified === (full ? s.total : 0) && state.integrity.length === 1 && state.integrity[0] === 'ok' &&
      !state.running && !state.operation && !s.pending.length && s.missing.length === (full ? 0 : s.total) && !s.unindexed.length &&
      s.namespace === v1 && s.layout === 'shortcode', 'Restore integrity failed')
   check(isDeepStrictEqual(original.summary.meta, s.meta) && original.records.length === restored.records.length &&
      s.total === restored.records.length && s.bytes === original.summary.bytes, 'Inventory changed since survey')
   for (let i=0;i<restored.records.length;i++) {
      const a = original.records[i], b = restored.records[i]
      for (const key of ['code','level','bytes','namespace','sha256','status','receipt'])
         check(a[key] === b[key], 'Restored inventory differs: ' + a.code)
   }
}

async function rehearse(dir, destination, full) {
   const {report,snapshot} = await loadSurvey(dir)
   const {info,state,before} = report
   check(before.paused && !before.job && !before.discovery && !before.workers.active && !before.workers.waiting &&
      !before.hold && !state.operation && !state.running && !state.settings.some(s=>s.enabled) &&
      !state.outbox.some(row=>row.leases) && !snapshot.summary.pending.length &&
      isDeepStrictEqual(before,report.after), 'Capture a stable, paused and drained survey with sharing off first')
   if (lab.includes(info.host)) check(qualified(report.qualification,info), 'Missing matching qualification report')
   check(!auditIssues(report,snapshot).some(x=>x !== 'unsettled outbox'), 'Resolve inventory or freeze issues before rehearsal')
   offline(info)
   await copyAndVerify(report,snapshot,destination,offline,full)
}

export async function copyAndVerify(report,snapshot,destination,assertStopped,full=false) {
   const {info,state} = report
   assertStopped(info)
   const relative = path.relative(process.cwd(),destination)
   check(path.isAbsolute(relative) || relative.startsWith('..'+path.sep), 'Use a private backup location outside the checkout')
   const plan = budget(report,snapshot.records.length,0,0,full)
   const disk = fs.statfsSync(path.dirname(destination))
   check(isDeepStrictEqual(state.integrity,['ok']) && snapshot.records.length === snapshot.summary.total,
      'Survey integrity check failed')
   check(plan.restoreFits && disk.bavail * disk.bsize >= plan.copy + plan.reserve,
      'Insufficient space for backup or isolated restore')
   fs.mkdirSync(destination, {mode:0o700})
   const archive = path.join(destination,'rollback.tar')
   const tar = ['run','--rm','--network=none','--pull=never','--read-only','--no-healthcheck','--user','0:0']
   const source = [...tar,...mounts(info),...outputMount(destination),'--entrypoint','tar',info.image]
   const mode = full ? 'full' : 'metadata'
   const meshFiles = full ? ['tiles/meshes'] : ['tiles/meshes/.fracto-mesh-store.json','tiles/meshes/inventory.sqlite']
   if (!full) {
      const files = JSON.parse(docker(...tar,...mounts(info),'--entrypoint','node',info.image,'-e',
         "console.log(JSON.stringify(require('node:fs').readdirSync('/source/tiles/meshes')))"))
      for (const suffix of ['-wal','-shm','-journal'])
         if (files.includes('inventory.sqlite'+suffix)) meshFiles.push('tiles/meshes/inventory.sqlite'+suffix)
   }
   console.log('Writing offline ' + mode + ' backup including index and configuration...')
   docker(...source,'-C','/source','-cf','/report/rollback.tar','index','configuration',
      ...(full ? [] : ['--no-recursion','tiles/meshes']), ...meshFiles)
   assertStopped(info)
   docker(...source,'-C','/source','-df','/report/rollback.tar')
   const sha256 = await hashFile(archive)
   write(path.join(destination,'backup.json'), {mode,info,sha256,created:new Date().toISOString(),survey:report.audit_sha256})
   const volume = 'fracto-mesh-rehearsal-' + randomUUID()
   check(docker('volume','create','--label','fracto.purpose=mesh-restore-rehearsal',volume) === volume,'Restore volume creation failed')
   console.log('Restoring only into new scratch volume ' + volume)
   const restore = [...tar,'--mount','type=volume,src='+volume+',dst=/source,volume-nocopy',
      ...outputMount(destination,true),'--entrypoint','tar',info.image,'-C','/source']
   docker(...restore,'-xf','/report/rollback.tar')
   docker(...restore,'-df','/report/rollback.tar')
   const restored = audit(info,destination,volume,mode)
   check(restored.index_sha256 === state.index_sha256 && restored.generation === state.generation && restored.server === state.server &&
      isDeepStrictEqual(restored.levels,state.levels) && isDeepStrictEqual(restored.targets,state.targets) &&
      isDeepStrictEqual(restored.settings,state.settings) && !restored.outbox.some(row=>row.leases),
      'Restored index, assignment, targets or sharing changed')
   verifyRestore(snapshot,read(path.join(destination,'audit.json')),restored,full)
   assertStopped(info)
   write(path.join(destination,'rehearsal.json'),{mode,volume,sha256,restored,verifiedAt:new Date().toISOString()})
   console.log(mode + ' restore verified against the installed image. Retain backup and scratch volume for review. No cutover performed.')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
   try {
      const [action, ...args] = process.argv.slice(2)
      if (action === 'survey' && args.length === 1) await survey(path.resolve(args[0]))
      else if (action === 'compare' && args.length === 4) await compare(args[0],args.slice(1))
      else if (['rehearse','rehearse-full'].includes(action) && args.length === 2) await rehearse(args[0],path.resolve(args[1]),action === 'rehearse-full')
      else if (action === 'budget' && args.length === 4) {
         const {report} = await loadSurvey(args[0])
         const result = budget(report,Number(args[1]),Number(args[2])*gib,Number(args[3])*gib)
         console.log(JSON.stringify(result,null,2))
         if (!result.migrationFits || !result.restoreFits) process.exitCode = 2
      } else throw Error('Use survey NEW_DIR | compare NEW_DIR DIR98 DIR182 DIR194 | budget DIR COUNT SOURCE_GiB EXTRA_GiB | rehearse[-full] FROZEN_DIR NEW_PRIVATE_DIR')
   } catch (error) { console.error(error.message); process.exitCode = 1 }
}
