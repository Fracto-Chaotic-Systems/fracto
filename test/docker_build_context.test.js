import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {gunzipSync} from 'node:zlib'
import test from 'node:test'
import {context_files, create_context_archive, context_filter} from '../scripts/docker_build_context.js'
import {build_windows_image, image_build_plan, retain_managed_image} from '../scripts/build_windows_image.js'

const fixture = t => {
   const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'fracto-context-test-'))
   const root = path.join(directory, 'source')
   fs.mkdirSync(root)
   const write = (relative, value) => {
      const filename = path.join(root, relative)
      fs.mkdirSync(path.dirname(filename), {recursive: true})
      fs.writeFileSync(filename, value)
   }
   write('.dockerignore', '/.git\n**/.git\n**/node_modules\n**/.env\n**/.env.*\n!**/.env.example\n/config\n/servers/fracto-ai-server/runtime\n')
   write('Dockerfile', 'FROM scratch\nCOPY . /context\n')
   t.after(() => {
      assert.equal(path.dirname(directory), path.resolve(os.tmpdir()))
      assert.ok(path.basename(directory).startsWith('fracto-context-test-'))
      fs.rmSync(directory, {recursive: true, force: true})
   })
   return {root, directory, write}
}

test('actual Docker context excludes host knowledge artifacts but retains reviewed inputs', () => {
   const included = context_filter(fs.readFileSync(new URL('../.dockerignore', import.meta.url), 'utf8'))
   assert.equal(included('servers/fracto-ai-server/generated/knowledge/ui-features.bundle.json'), false)
   assert.equal(included('servers/fracto-ai-server/subject_providers/ui.json'), true)
   assert.equal(included('servers/fracto-ui/src/features/catalog.json'), true)
   assert.equal(included('servers/fracto-asset-server/instruments/.instrument-transfer/sessions/private.json'), false)
   assert.equal(included('servers/fracto-asset-server/instruments/.instrument-transfer/packages/private.verified'), false)
   assert.equal(included('servers/fracto-asset-server/instruments/transfer_publication.js'), true)
   assert.equal(included('test/test.json'), false)
   assert.equal(included('servers/fracto-data-server/config/mysql.json'), false)
   assert.equal(included('test/docker_build_context.test.js'), true)
   assert.equal(included('tmp/release/servers/fracto-ui/index.html'), false)
   assert.equal(included('Claude outputs/characters/docents/docents.blend'), false)
   assert.equal(included('servers/fracto-asset-server/models/catalog.json'), true)
})

// Decode independently, checking each USTAR checksum and payload boundary.
const unpack = archive => {
   const bytes = gunzipSync(fs.readFileSync(archive))
   const records = new Map()
   let offset = 0
   const text = (header, start, length) => header.subarray(start, start + length).toString().replace(/\0.*$/s, '')
   while (bytes.subarray(offset, offset + 512).some(value => value !== 0)) {
      const header = bytes.subarray(offset, offset + 512)
      assert.equal(text(header, 257, 6), 'ustar')
      const expected = Number.parseInt(text(header, 148, 8).trim(), 8)
      let sum = 0
      for (let index = 0; index < 512; index++) sum += index >= 148 && index < 156 ? 32 : header[index]
      assert.equal(sum, expected)
      const prefix = text(header, 345, 155)
      const name = (prefix ? `${prefix}/` : '') + text(header, 0, 100)
      const size = Number.parseInt(text(header, 124, 12), 8)
      records.set(name, bytes.subarray(offset + 512, offset + 512 + size))
      offset += 512 + Math.ceil(size / 512) * 512
   }
   assert.ok(bytes.subarray(offset, offset + 1024).equals(Buffer.alloc(1024)))
   return records
}

test('archive excludes credentials, local engines, dependencies and Git while preserving source and examples', async t => {
   const {root, directory, write} = fixture(t)
   for (const name of ['.env', '.env.local', '.git/config', 'config/mysql.json',
      'servers/ai/.env', 'servers/ai/.git/config', 'servers/ai/node_modules/private.js',
      'servers/fracto-ai-server/runtime/inference/machine-token',
      'servers/fracto-ai-server/runtime/ollama/models/weights']) write(name, 'must not ship')
   const binary = Buffer.from([0, 255, 128, 13, 10, 0, 42])
   write('source/binary.dat', binary)
   write('.env.example', 'FRACTO_AI_MODEL=')
   write('servers/ai/.env.example', 'FRACTO_AI_MODEL=')
   const longName = `source/${'long-directory-'.repeat(7)}/data.bin`
   write(longName, binary)
   const archive = path.join(directory, 'context.tar.gz')
   const result = await create_context_archive(root, archive)
   const contents = unpack(archive)
   assert.equal(contents.size, result.files)
   assert.deepEqual([...contents.keys()].sort(), ['.dockerignore', '.env.example', 'Dockerfile', 'servers/ai/.env.example', 'source/binary.dat', longName].sort())
   assert.ok(contents.get('source/binary.dat').equals(binary))
   assert.ok(contents.get(longName).equals(binary))
   write('source/binary.dat', 'new source')
   const second = path.join(directory, 'new-context.tar.gz')
   await create_context_archive(root, second)
   assert.equal(unpack(second).get('source/binary.dat').toString(), 'new source')
})

test('unsupported ignore syntax and archives inside source fail explicitly', async t => {
   const {root, write} = fixture(t)
   await assert.rejects(create_context_archive(root, path.join(root, 'context.tar.gz')), /outside/)
   write('.dockerignore', '/private\n!private/secret\n')
   assert.throws(() => context_files(root), /Unsupported/)
})

const configuration = root => ({services: {
   fracto: {image: 'fracto:local', build: {context: root, dockerfile: 'Dockerfile', args: {VITE_FRACTO_PROD_URL: 'https://example.invalid/path?a=1&b=2'}}},
   'fracto-dev': {image: 'fracto:dev', build: {context: root, target: 'development'}},
}})

test('Compose settings preserve image names, build arguments and development target without shell interpolation', t => {
   const {root} = fixture(t)
   const plan = image_build_plan(configuration(root), root, 'dev')
   assert.deepEqual(plan.map(item => item.name), ['fracto', 'fracto-dev'])
   assert.ok(plan[0].args.includes('VITE_FRACTO_PROD_URL=https://example.invalid/path?a=1&b=2'))
   assert.ok(plan[0].args.includes('fracto:local'))
   assert.ok(plan[1].args.includes('fracto:dev'))
   assert.equal(plan[1].args[plan[1].args.indexOf('--target') + 1], 'development')
   assert.equal(plan[0].args.at(-1), '-')
   const incompatible = configuration(root)
   incompatible.services.fracto.build.secrets = ['private']
   assert.throws(() => image_build_plan(incompatible, root, 'prod'), /Unsupported Compose/)
   assert.throws(() => image_build_plan(configuration(root), root, 'invalid'), /Expected/)
})

test('only a checked build skips Docker tests and limits the context to selected source', async t => {
   const {root, write} = fixture(t)
   write('ignored-local-file', 'not tracked')
   for (const checked of [false, true]) {
      await build_windows_image({
         root, mode: 'prod', log() {},
         checked_files: checked ? new Set(['Dockerfile']) : undefined,
         run_sync: () => ({status: 0, stdout: JSON.stringify(configuration(root))}),
         run_build: async (args, archive) => {
            assert.equal(args.includes('FRACTO_PRECHECKED=1'), checked)
            assert.equal(args.at(-1), '-')
            assert.equal(unpack(archive).has('ignored-local-file'), !checked)
         },
      })
   }
   const source = fs.readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8')
   assert.match(source, /ARG FRACTO_PRECHECKED=0\s+RUN if .*FRACTO_PRECHECKED.*then npm run check:push; fi\s+RUN npm --prefix servers\/fracto-ui run prebuild/)
})

test('model inputs bypass gzip, preserve original resources and exclude untracked or ignored data', async t => {
   const {root,write}=fixture(t)
   const base='servers/fracto-asset-server/models/duck/'
   const kept=['asset.json','source/files/duck.zip','source/license.txt','runtime/a.glb']
   for (const f of [...kept,'extra','.env']) write(base+f,f)
   write('.git/HEAD','ref')
   let models
   await build_windows_image({root,checked_files:new Set(['Dockerfile', ...[...kept,'.env'].map(f=>base+f)]),
      run_sync:()=>({status:0,stdout:JSON.stringify(configuration(root))}),log(){},
      run_build:async(args,archive)=>{
         assert.deepEqual([...unpack(archive).keys()],['Dockerfile'])
         assert.ok(args.includes('FRACTO_MODEL_SOURCE=checked-models'))
         models=args[args.indexOf('--build-context')+1].slice('checked-models='.length)
         for (const f of kept) assert.equal(fs.readFileSync(path.join(models,base,f),'utf8'),f)
         for (const f of ['extra','.env']) assert.ok(!fs.existsSync(path.join(models,base,f)))
      }})
   assert.ok(!fs.existsSync(models))
})

test('repeat builds keep a stable asset path and never adopt a stale working directory',async t=>{
   const {root,write}=fixture(t)
   const component='servers/fracto-asset-server/components/fixture/runtime.glb'
   const stable=path.join(root,'.git','fracto-models-context')
   write('.git/HEAD','ref')
   const build=async (body,occupied=false)=>{
      write(component,body)
      await build_windows_image({
         root,checked_files:new Set(['Dockerfile',component]),log(){},
         run_sync:()=>({status:0,stdout:JSON.stringify(configuration(root))}),
         run_build:async(args,archive)=>{
            const context=args[args.indexOf('--build-context')+1].slice('checked-models='.length)
            assert.equal(context===stable,!occupied)
            assert.ok(!unpack(archive).has(component))
            assert.equal(fs.readFileSync(path.join(context,component),'utf8'),body)
            assert.ok(!fs.existsSync(path.join(context,'stale')))
         }
      })
   }
   await build('first')
   await build('updated')
   write('.git/fracto-models-context/stale','existing')
   await build('third',true)
   assert.equal(fs.readFileSync(path.join(stable,'stale'),'utf8'),'existing')
})

test('Docker cache inputs isolate UI, validation, models and dependency pruning',()=>{
   const file=fs.readFileSync(new URL('../Dockerfile',import.meta.url),'utf8')
   const stage=name=>file.split('FROM dependencies AS '+name)[1].split('\nFROM ')[0]
   assert.deepEqual([...stage('ui-build').matchAll(/^COPY (\S+)/gm)].map(m=>m[1]),['sdk/','servers/fracto-ui/'])
   assert.match(stage('ui-build'),/--ignore-scripts run build/)
   assert.doesNotMatch(stage('production-dependencies'),/^COPY /m)
   for(const name of ['checked','production-models','production-dependencies','ui-build'])
      assert.ok(file.includes('COPY --from='+name+' '))
})

test('H3 local build forwards both immutable bases and checks the runtime in each stage', async t => {
   const {root} = fixture(t)
   const spec = {node:'22.24.0', build:'node:22.24.0-bookworm@sha256:'+'a'.repeat(64), runtime:'node:22.24.0-bookworm-slim@sha256:'+'b'.repeat(64)}
   await build_windows_image({
      root, mode:'prod', runtime:{spec}, checked_files:new Set(['Dockerfile']), log(){},
      run_sync:()=>({status:0,stdout:JSON.stringify(configuration(root))}),
      run_build:async args=>{
         for(const arg of ['FRACTO_BUILD_BASE='+spec.build,'FRACTO_RUNTIME_BASE='+spec.runtime,'FRACTO_EXPECT_NODE='+spec.node])
            assert.ok(args.includes(arg))
      },
   })
   const file=fs.readFileSync(new URL('../Dockerfile',import.meta.url),'utf8')
   assert.equal(file.match(/node -p process.versions.node/g).length,2)
})

test('development builds reuse one fresh archive, and success/failure remove only their own temporary context', async t => {
   const {root} = fixture(t)
   let archives = []
   const run_sync = (command, args) => {
      assert.equal(command, 'docker')
      assert.ok(args.includes('compose.dev.yaml'))
      return {status: 0, stdout: JSON.stringify(configuration(root))}
   }
   await build_windows_image({root, mode: 'dev', run_sync, log() {}, run_build: async (args, archive) => {
      archives.push(archive)
      assert.ok(unpack(archive).has('Dockerfile'))
   }})
   assert.equal(archives.length, 2)
   assert.equal(archives[0], archives[1])
   assert.equal(fs.existsSync(path.dirname(archives[0])), false)
   archives = []
   await assert.rejects(build_windows_image({root, mode: 'dev', run_sync, log() {}, run_build: async (args, archive) => {
      archives.push(archive)
      throw new Error('simulated build failure')
   }}), /simulated build failure/)
   assert.equal(archives.length, 1)
   assert.equal(fs.existsSync(path.dirname(archives[0])), false)
})

test('cold boot uses archive builds and prevents Compose from implicitly rebuilding at startup', () => {
   const source = fs.readFileSync(new URL('../scripts/cold_boot.bat', import.meta.url), 'utf8')
   assert.match(source, /node scripts\\build_windows_image\.js %cold_boot_mode%/)
   assert.doesNotMatch(source, /docker compose build/)
   assert.match(source, /up -d --no-build fracto\r?\n/)
   assert.match(source, /up -d --no-build fracto-dev/)
})


test('managed rebuild retains and verifies the exact active image before replacing its tag', t => {
   const {root, write} = fixture(t)
   const id = 'a'.repeat(64), image = 'sha256:' + 'b'.repeat(64)
   write('.fracto-production.json', JSON.stringify({schema_version: 1, current: {container_id: id, image_id: image, name: 'fracto-production'}}))
   const calls = []
   const run_sync = (exe, args) => { calls.push(args); return {status: 0, stdout: args.includes('{{.Name}}') ? '/fracto-production' : image} }
   assert.equal(retain_managed_image({root, run_sync, log() {}}), 'fracto:retained-' + 'b'.repeat(64))
   assert.deepEqual(calls[1], ['container', 'inspect', '--format', '{{.Name}}', id])
   assert.deepEqual(calls[3], ['image', 'tag', image, 'fracto:retained-' + 'b'.repeat(64)])
   assert.deepEqual(calls[4], ['image', 'inspect', '--format', '{{.Id}}', 'fracto:retained-' + 'b'.repeat(64)])
})

test('missing managed image or changed container identity prevents build execution', async t => {
   const {root, write} = fixture(t)
   const image = 'sha256:' + 'b'.repeat(64)
   write('.fracto-production.json', JSON.stringify({schema_version: 1, current: {container_id: 'a'.repeat(64), image_id: image, name: 'fracto-production'}}))
   for (const missing of [false, true]) {
      let built = false
      const run_sync = (exe, args) => args[0] === 'compose' ? {status: 0, stdout: JSON.stringify(configuration(root))} :
         args[0] === 'container' ? {status: 0, stdout: args.includes('{{.Name}}') ? '/fracto-production' : missing ? image : 'sha256:' + 'c'.repeat(64)} : {status: 1, stdout: ''}
      await assert.rejects(build_windows_image({root, run_sync, log() {}, run_build: async () => {built = true}}), /refusing image rebuild|restore its retained archive/)
      assert.equal(built, false)
   }
})

test('renamed retained production is rejected before image tags or builds change', async t => {
   const {root, write} = fixture(t)
   const image = 'sha256:' + 'b'.repeat(64)
   write('.fracto-production.json', JSON.stringify({schema_version: 1, current: {container_id: 'a'.repeat(64), image_id: image, name: 'fracto-production'}}))
   const calls = []
   let built = false
   const run_sync = (exe, args) => {
      calls.push(args)
      return {status: 0, stdout: args[0] === 'compose' ? JSON.stringify(configuration(root)) : args.includes('{{.Name}}') ? '/fracto-production-rollback-retained' : image}
   }
   await assert.rejects(build_windows_image({root, run_sync, log() {}, run_build: async () => {built = true}}), /container name changed; refusing image rebuild/)
   assert.equal(built, false)
   assert.equal(calls.some(args => args[0] === 'image'), false)
})
