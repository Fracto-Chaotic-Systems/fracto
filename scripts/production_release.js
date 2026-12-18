import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash, randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {isDeepStrictEqual} from 'node:util'
import {repository_inventory} from './repository_inventory.js'
import {git, revisions, verify_sources} from './push_check.js'
import {build_windows_image, image_build_plan, retain_managed_image} from './build_windows_image.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const image_id = /^sha256:[0-9a-f]{64}$/
const docker = args => execFileSync('docker', args, {
   cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 ** 2, stdio: ['ignore', 'pipe', 'inherit'],
}).trim()

async function checksum(file) {
   const hash = createHash('sha256')
   for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
   return hash.digest('hex')
}

const inspect = (run, ref) => run(['image', 'inspect', '--format', '{{.Id}}', ref])

function verify_tag(run, image) {
   if (inspect(run, 'fracto:local') !== image) throw new Error('Production tag mismatch')
}

// Keep ignored host files out of the release, even if .dockerignore misses one.
export async function build_release(root, directory, run = docker, build = build_windows_image) {
   const relative = path.relative(root, directory || root)
   if (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
      throw new Error('Choose a new output directory outside the checkout')
   const commits = revisions(root)
   fs.mkdirSync(directory)
   const source = fs.mkdtempSync(path.join(os.tmpdir(), 'fracto-release-'))
   try {
      for (const {directory: repo} of repository_inventory(root)) {
         const prefix = path.join(source, path.relative(root, repo)).replaceAll('\\', '/') + '/'
         git(repo, 'checkout-index', '--all', '--prefix=' + prefix)
      }
      execFileSync(process.execPath, ['scripts/write_build_info.js'], {cwd: root, stdio: 'inherit'})
      fs.copyFileSync(path.join(root, 'build-info.json'), path.join(source, 'build-info.json'))
      verify_sources(root, commits)
      const release_tag = 'fracto:release-' + randomUUID()
      const [{args}] = await build({root, source, mode: 'prod', release_tag})
      const id = inspect(run, release_tag)
      if (!image_id.test(id)) throw new Error('Missing release image ID')
      const archive = path.join(directory, 'image.tar')
      // Saving by ID avoids replacing any deployment tags during load.
      run(['image', 'save', '--output', archive, id])
      const manifest = {
         schema: 1, commits, image: id, archive_sha256: await checksum(archive),
         build_options: args.slice(args.indexOf('--tag') + 2),
      }
      const file = path.join(directory, 'release.json')
      fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n', {flag: 'wx'})
      console.log('Release image ' + id)
      console.log('FRACTO_RELEASE_SHA256=' + await checksum(file))
   } finally {
      fs.rmSync(source, {recursive: true, force: true})
   }
}

function read_release(directory, digest) {
   if (!directory || !/^[a-f0-9]{64}$/.test(digest || ''))
      throw new Error('Set FRACTO_RELEASE_DIR and FRACTO_RELEASE_SHA256 from the trusted build')
   const data = fs.readFileSync(path.join(directory, 'release.json'))
   if (createHash('sha256').update(data).digest('hex') !== digest)
      throw new Error('Release manifest checksum mismatch')
   const manifest = JSON.parse(data)
   if (manifest.schema !== 1 || !image_id.test(manifest.image)) throw new Error('Invalid release manifest')
   return manifest
}

export async function import_release(root, directory, digest, run = docker) {
   const manifest = read_release(directory, digest)
   verify_sources(root, manifest.commits)
   const config = JSON.parse(run(['compose', '-f', 'compose.yaml', 'config', '--format', 'json']))
   const [{args}] = image_build_plan(config, root, 'prod')
   if (!isDeepStrictEqual(manifest.build_options, args.slice(args.indexOf('--tag') + 2)))
      throw new Error('Production build options differ. Check FRACTO_PROD_URL')
   const archive = path.join(directory, 'image.tar')
   if (await checksum(archive) !== manifest.archive_sha256) throw new Error('Release archive checksum mismatch')
   retain_managed_image({root})
   run(['image', 'load', '--input', archive])
   if (inspect(run, manifest.image) !== manifest.image) throw new Error('Loaded image identity mismatch')
   run(['run', '--rm', '--pull=never', '--network=none', '--entrypoint', 'node', manifest.image, '--version'])
   verify_sources(root, manifest.commits)
   run(['image', 'tag', manifest.image, 'fracto:local'])
   verify_tag(run, manifest.image)
   console.log('Verified production image ' + manifest.image)
}

export async function ready(root, directory, digest, run = docker, request = fetch) {
   const {image} = read_release(directory, digest)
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
      const {FRACTO_RELEASE_DIR: directory, FRACTO_RELEASE_SHA256: digest} = process.env
      switch (process.argv[2]) {
         case 'build': await build_release(ROOT, process.argv[3]); break
         case 'import': await import_release(ROOT, directory, digest); break
         case 'verify-tag': verify_tag(docker, read_release(directory, digest).image); break
         case 'ready': await ready(ROOT, directory, digest); break
         default: throw new Error('Expected build, import, verify-tag or ready')
      }
   } catch (error) { console.error(error.message); process.exitCode = 1 }
}
