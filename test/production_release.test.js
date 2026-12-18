import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash, randomUUID} from 'node:crypto'
import {execFileSync, spawnSync} from 'node:child_process'
import {git, install_hooks} from '../scripts/push_check.js'
import {build_release, import_release, ready} from '../scripts/production_release.js'

function workspace(t) {
   const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fracto release '))
   t.after(() => fs.rmSync(temp, {recursive: true, force: true, maxRetries: 5}))
   const root = path.join(temp, 'source')
   const service = path.join(root, 'servers', 'fracto-demo')
   fs.mkdirSync(service, {recursive: true})
   fs.mkdirSync(path.join(root, 'scripts'))
   for (const file of ['push_check.js', 'repository_inventory.js', 'write_build_info.js'])
      fs.copyFileSync(new URL('../scripts/' + file, import.meta.url), path.join(root, 'scripts', file))
   fs.writeFileSync(path.join(root, '.gitignore'), 'servers/\nbuild-info.json\nprivate\n')
   fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
      type: 'module', fracto: {serviceRepositories: ['fracto-demo']},
      scripts: {check: 'node check.cjs'},
   }))
   fs.writeFileSync(path.join(root, 'check.cjs'),
      "require('fs').appendFileSync('private', 'checked'); if (process.env.FAIL_FIXTURE) process.exit(3)")
   fs.writeFileSync(path.join(service, 'app.js'), 'export default 1')
   for (const cwd of [root, service]) {
      git(cwd, 'init', '-q')
      git(cwd, 'add', '.')
      git(cwd, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '-qm', 'initial')
   }
   return {root, service, output: path.join(temp, 'release'), remote: path.join(temp, 'remote')}
}

test('real Git pushes run the root gate for each repository and propagate failure', t => {
   const {root, service, remote} = workspace(t)
   install_hooks(root)
   install_hooks(root)
   git(root, 'init', '--bare', remote)
   const push = (cwd, fail) => spawnSync('git', ['push', remote, 'HEAD:refs/heads/' + path.basename(cwd)], {
      cwd, encoding: 'utf8', env: {...process.env, FAIL_FIXTURE: fail ? '1' : ''},
   })
   for (const cwd of [root, service]) {
      assert.notEqual(push(cwd, true).status, 0)
      const result = push(cwd, false)
      assert.equal(result.status, 0, result.stderr)
   }
   git(service, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '--allow-empty', '-qm', 'new head')
   const stale = spawnSync('git', ['push', remote, 'HEAD~1:refs/heads/older'], {cwd: service, encoding: 'utf8'})
   assert.notEqual(stale.status, 0)
   assert.match(stale.stderr, /Check out the commit being pushed/)
   assert.equal(fs.readFileSync(path.join(root, 'private'), 'utf8'), 'checked'.repeat(4))
   fs.writeFileSync(path.join(service, '.git/hooks/pre-push'), 'custom')
   assert.throws(() => install_hooks(root), /Preserving existing hook/)
})

test('failed image build cannot publish a release and missing host credentials fail closed', async t => {
   const {root, output} = workspace(t)
   const unexpected = () => assert.fail('Unexpected Docker operation')
   await assert.rejects(build_release(root, output, unexpected, async () => {
      throw new Error('Docker check failed')
   }), /Docker check failed/)
   assert.equal(fs.existsSync(path.join(output, 'release.json')), false)
   await assert.rejects(import_release(root, output, undefined, unexpected), /FRACTO_RELEASE_SHA256/)
})

test('one checked snapshot supplies two hosts and rejects incorrect releases before activation', async t => {
   const {root, service, output} = workspace(t)
   fs.writeFileSync(path.join(root, 'private'), 'secret')
   const image = 'sha256:' + 'a'.repeat(64)
   let builds = 0, loads = 0, tags = 0, wrong = false, url = 'fixture'
   const run = args => {
      switch (args.slice(0, 2).join(' ')) {
         case 'compose -f': return JSON.stringify({services: {fracto: {
            image: 'fracto:local', build: {context: root, args: {URL: url}},
         }}})
         case 'image inspect': return wrong ? 'wrong' : image
         case 'image save': assert.equal(args[4], image); return fs.writeFileSync(args[3], 'archive')
         case 'image load': loads++; return
         case 'run --rm': assert.equal(args.at(-2), image); return
         case 'image tag': tags++; assert.deepEqual(args.slice(2), [image, 'fracto:local']); return
         case 'compose ps': return 'f'.repeat(64)
         case 'container inspect': return image + ' true'
         default: assert.fail(args.join(' '))
      }
   }
   await build_release(root, output, run, async ({source, release_tag}) => {
      builds++
      assert.ok(!fs.existsSync(path.join(source, 'private')))
      assert.ok(fs.existsSync(path.join(source, 'servers/fracto-demo/app.js')))
      assert.ok(fs.existsSync(path.join(source, 'build-info.json')))
      return [{args: ['build', '--tag', release_tag, '--build-arg', 'URL=fixture', '-']}]
   })
   const digest = createHash('sha256').update(fs.readFileSync(path.join(output, 'release.json'))).digest('hex')
   const deploy = () => import_release(root, output, digest, run)
   await assert.rejects(import_release(root, output, '0'.repeat(64), run), /manifest checksum/)
   url = 'other'
   await assert.rejects(deploy(), /build options/)
   url = 'fixture'
   fs.writeFileSync(path.join(service, 'dirty'), 'unverified')
   await assert.rejects(deploy(), /fracto-demo/)
   fs.unlinkSync(path.join(service, 'dirty'))
   assert.equal(loads, 0)
   wrong = true
   await assert.rejects(deploy(), /identity/)
   assert.equal(tags, 0)
   wrong = false
   for (let host = 0; host < 2; host++) {
      await deploy()
      await ready(root, output, digest, run, async () => ({ok: true}))
   }
   assert.equal(builds, 1)
   assert.equal(tags, 2)
   await assert.rejects(ready(root, output, digest, () => 'a'.repeat(64),
      () => assert.fail('Readiness should not be requested for the wrong image')), /not running/)
   fs.appendFileSync(path.join(output, 'image.tar'), 'corrupt')
   await assert.rejects(deploy(), /archive checksum/)
   assert.equal(loads, 3)
   git(service, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '--allow-empty', '-qm', 'other')
   await assert.rejects(deploy(), /revisions differ/)
})

test('Docker release round trip with disposable tags', {
   skip: process.env.FRACTO_RELEASE_SMOKE !== '1',
}, async t => {
   const {root, output} = workspace(t)
   const name = 'fracto:test-' + randomUUID()
   fs.writeFileSync(path.join(root, 'compose.yaml'), 'services:\n  fracto:\n    image: fracto:local\n    build: .\n')
   fs.writeFileSync(path.join(root, '.dockerignore'), '**/.git\n')
   fs.writeFileSync(path.join(root, 'Dockerfile'),
      'FROM node:22-bookworm-slim\nWORKDIR /app\nCOPY . .\nRUN npm run check\n')
   git(root, 'add', '.')
   git(root, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '-qm', 'build fixture')
   const run = args => {
      const cmd = args.map(arg => arg === 'fracto:local' ? name : arg)
      return execFileSync('docker', cmd, {cwd: root, encoding: 'utf8'}).trim()
   }
   let tag
   await build_release(root, output, args => {
      if (args.at(-1).startsWith('fracto:release-')) tag = args.at(-1)
      return run(args)
   })
   assert.match(tag, /^fracto:release-[a-f0-9-]+$/)
   run(['image', 'rm', tag])
   const digest = createHash('sha256').update(fs.readFileSync(path.join(output, 'release.json'))).digest('hex')
   await import_release(root, output, digest, run)
   run(['image', 'rm', name])
})
