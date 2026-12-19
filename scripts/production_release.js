import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {repository_inventory} from './repository_inventory.js'
import {checked_ref, confirm_main, git, revisions, verify_sources} from './push_check.js'
import {build_windows_image, image_build_plan} from './build_windows_image.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const image_id = /^sha256:[0-9a-f]{64}$/
const docker = args => execFileSync('docker', args, {
   cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 ** 2, stdio: ['ignore', 'pipe', 'inherit'],
}).trim()

export function verify_main(root) {
   const commits = revisions(root)
   confirm_main(root, commits)
   console.log('Verified ' + checked_ref(commits))
   return commits
}

export async function compare_hosts(commits, origins, request = fetch) {
   const failures = []
   for (const origin of origins) {
      const url = new URL('/api/main/healthz', origin)
      try {
         const response = await request(url, {signal: AbortSignal.timeout(10000), redirect: 'error'})
         if (!response.ok) throw new Error('HTTP ' + response.status)
         const {build_info, status} = await response.json()
         if (status !== 'ready') failures.push(url.origin + ': not ready')
         for (const [name, expected] of Object.entries(commits)) {
            const repo = build_info?.repositories?.[name]
            if (repo?.revision !== expected || repo.dirty)
               failures.push(`${url.origin} ${name}: running ${repo?.revision || 'unknown'}${repo?.dirty ? ' (dirty)' : ''}, expected ${expected}`)
         }
      } catch (error) { failures.push(url.origin + ': ' + error.message) }
   }
   if (failures.length) throw new Error(failures.join('\n'))
   if (origins.length) console.log('All requested servers are ready and match the checked revisions.')
}

// The local record is a cache key only. Check the remote marker on every deployment.
function record_file(root) {
   return git(root, 'rev-parse', '--path-format=absolute', '--git-path', 'fracto-build.json')
}

function local_image(run) {
   const id = run(['image', 'inspect', '--format', '{{.Id}}', 'fracto:local'])
   if (!image_id.test(id)) throw new Error('Invalid production image ID')
   return id
}

export function verify_tag(root, run = docker) {
   const {image, commits} = JSON.parse(fs.readFileSync(record_file(root), 'utf8'))
   verify_sources(root, commits)
   if (local_image(run) !== image) throw new Error('Production tag changed after build')
   return image
}

function tracked_files(root) {
   const files = new Set(['build-info.json'])
   for (const {directory} of repository_inventory(root)) {
      const prefix = path.relative(root, directory).replaceAll('\\', '/')
      for (const file of git(directory, 'ls-files', '-z').split('\0').filter(Boolean))
         files.add(prefix ? prefix + '/' + file : file)
   }
   return files
}

export async function build_local(root, run = docker, build = build_windows_image) {
   const commits = verify_main(root)
   const file = record_file(root)
   const config = JSON.parse(run(['compose', '-f', 'compose.yaml', 'config', '--format', 'json']))
   const [{args}] = image_build_plan(config, root, 'prod')
   const dir = process.env.FRACTO_RUNTIME_RELEASES
   if (dir) {
      const relative = path.relative(root, dir)
      if (!path.isAbsolute(relative) && !relative.startsWith('..'+path.sep)) throw Error('Use an external runtime trust directory')
      const {verifyOrigins} = await import('./runtime_release.js')
      verifyOrigins(root)
   }
   const runtime = dir ? (await import('./runtime_release.js')).buildPins(commits,dir) : undefined
   const key = JSON.stringify([checked_ref(commits), args, ...(runtime ? [runtime.manifest] : [])])
   if (fs.existsSync(file)) {
      const previous = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (previous.key === key && previous.manifest === runtime?.manifest) {
         let current
         try { current = local_image(run) } catch { /* Docker cache was removed */ }
         if (current && current === previous.image) {
            console.log('Reusing unchanged local production image ' + current)
            return current
         }
      }
   }
   execFileSync(process.execPath, ['scripts/write_build_info.js'], {cwd: root, stdio: 'inherit'})
   await build({root, mode: 'prod', checked_files: tracked_files(root), runtime})
   verify_sources(root, commits)
   const image = local_image(run)
   fs.writeFileSync(file, JSON.stringify({key, commits, image, manifest:runtime?.manifest}))
   return image
}

export async function ready(root, run = docker, request = fetch) {
   const image = verify_tag(root, run)
   const registry = path.join(root, '.fracto-production.json')
   const container = fs.existsSync(registry)
      ? JSON.parse(fs.readFileSync(registry, 'utf8')).current.container_id
      : run(['compose', 'ps', '-q', 'fracto'])
   if (!/^[a-f0-9]{12,64}$/.test(container) ||
      run(['container', 'inspect', '--format', '{{.Image}} {{.State.Running}}', container]) !== image + ' true')
      throw new Error('Expected production image is not running')
   const deadline = Date.now() + 300000
   do {
      const response = await request('http://127.0.0.1:3001/readyz', {
         signal: AbortSignal.timeout(5000), redirect: 'error',
      }).catch(() => null)
      await response?.body?.cancel()
      if (response?.ok) return console.log('Production is ready on ' + image)
      await delay(2000)
   } while (Date.now() < deadline)
   throw new Error('Production readiness timed out. Inspect service logs')
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
   try {
      switch (process.argv[2]) {
         case 'verify': await compare_hosts(verify_main(ROOT), process.argv.slice(3)); break
         case 'build': await build_local(ROOT); break
         case 'verify-tag': verify_tag(ROOT); break
         case 'ready': await ready(ROOT); break
         default: throw new Error('Expected verify, build, verify-tag or ready')
      }
   } catch (error) { console.error(error.message); process.exitCode = 1 }
}
