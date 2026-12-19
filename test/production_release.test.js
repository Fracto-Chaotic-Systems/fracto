import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawnSync} from 'node:child_process'
import {git, install_hooks} from '../scripts/push_check.js'
import {build_local, compare_hosts, verify_main, verify_tag, ready} from '../scripts/production_release.js'

import {coordinated_push} from '../scripts/push_repositories.js'

// Direct test runs may inherit the real publisher settings from a lab account.
for (const name of Object.keys(process.env))
   if (/^FRACTO_((RUNTIME|LISTENER)_|AUTO_DEPLOY$)/i.test(name)) delete process.env[name]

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
      scripts: {'check:push': 'node check.cjs'},
   }))
   fs.writeFileSync(path.join(root, 'check.cjs'),
      "require('fs').appendFileSync('private', 'checked'); if (process.env.FAIL_FIXTURE || process.env.FRACTO_AUTO_DEPLOY) process.exit(3)")
   fs.writeFileSync(path.join(service, 'app.js'), 'export default 1')
   for (const cwd of [root, service]) {
      git(cwd, 'init', '-q', '-b', 'main')
      git(cwd, 'add', '.')
      git(cwd, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '-qm', 'initial')
   }
   return {root, service, output: path.join(temp, 'release'), remote: path.join(temp, 'remote')}
}

test('lab comparison identifies stale, missing and dirty running revisions', async () => {
   const commits = {fracto: 'aaa', service: 'bbb'}
   const request = async url => {
      assert.equal(url.pathname, '/api/main/healthz')
      const repositories = url.hostname === 'current'
         ? {fracto: {revision: 'aaa'}, service: {revision: 'bbb'}}
         : {service: {revision: 'old', dirty: true}}
      return {ok: true, json: async () => ({status: 'ready', build_info: {repositories}})}
   }
   await compare_hosts(commits, ['http://current'], request)
   await assert.rejects(compare_hosts(commits, ['http://current', 'http://stale'], request),
      /stale fracto: running unknown.*\n.*stale service: running old \(dirty\)/)
})

test('real Git pushes run the root gate for each repository and propagate failure', t => {
   const {root, service, remote} = workspace(t)
   install_hooks(root)
   install_hooks(root)
   git(root, 'init', '--bare', remote)
   const push = (cwd, fail) => spawnSync('git', ['push', remote, 'HEAD:refs/heads/' + path.basename(cwd)], {
      cwd, encoding: 'utf8', env: {...process.env, FRACTO_AUTO_DEPLOY: '1', FAIL_FIXTURE: fail ? '1' : ''},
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

function paired(t) {
   const fixture = workspace(t)
   const {root, service, remote} = fixture
   for (const cwd of [root, service]) {
      const target = remote + path.basename(cwd)
      git(cwd, 'init', '--bare', target)
      git(cwd, 'remote', 'add', 'origin', target)
      git(cwd, 'push', '-u', 'origin', 'main')
      git(cwd, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '--allow-empty', '-qm', 'change')
   }
   install_hooks(root)
   return fixture
}

test('one host gate covers coordinated branch and tag pushes, then local builds verify the set', async t => {
   const {root, service} = paired(t)
   git(service, 'tag', 'milestone/old', 'HEAD~1')
   assert.throws(() => verify_main(root), /coordinated push|remote main/)
   coordinated_push(root)
   coordinated_push(root) // Already published, no new tests or writes.
   const checks = () => fs.readFileSync(path.join(root, 'private'), 'utf8')
   assert.equal(checks(), 'checked')
   let builds = 0, url = 'a', image = 'sha256:' + 'a'.repeat(64)
   const run = args => {
      if (args[0] === 'compose' && args.includes('config'))
         return JSON.stringify({services: {fracto: {image: 'fracto:local', build: {context: root, args: {URL: url}}}}})
      if (args[0] === 'image') return image
      if (args[0] === 'compose') return 'f'.repeat(64)
      if (args[0] === 'container') return image + ' true'
      assert.fail(args.join(' '))
   }
   const build = async ({checked_files}) => {
      assert.ok(checked_files.has('servers/fracto-demo/app.js'))
      assert.ok(checked_files.has('build-info.json'))
      assert.ok(!checked_files.has('private'))
      builds++
   }
   await build_local(root, run, build)
   await build_local(root, run, build)
   assert.equal(builds, 1)
   await ready(root, run, async () => ({ok: true}))
   url = 'b'
   await build_local(root, run, build)
   assert.equal(builds, 2)
   image = 'sha256:' + 'b'.repeat(64)
   assert.throws(() => verify_tag(root, run), /tag changed/)
   assert.equal(checks(), 'checked')
   fs.writeFileSync(path.join(service, 'dirty'), 'changed')
   assert.throws(() => verify_main(root), /fracto-demo/)
   fs.unlinkSync(path.join(service, 'dirty'))
   git(service, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '--allow-empty', '-qm', 'partial')
   assert.throws(() => verify_main(root), /coordinated push|remote main/)
   git(service, 'push', 'origin', 'main')
   await assert.rejects(build_local(root, run, build), /coordinated push/)
   assert.equal(builds, 2)
})

test('failed coordinated gate leaves every remote unchanged', t => {
   const {root, service} = paired(t)
   fs.writeFileSync(path.join(root, 'check.cjs'), 'process.exit(1)')
   git(root, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '-qam', 'break checks')
   const remote_heads = () => [root, service].map(cwd => git(cwd, 'ls-remote', 'origin', 'refs/heads/main'))
   const before = remote_heads()
   assert.throws(() => coordinated_push(root), /check:push/)
   assert.deepEqual(remote_heads(), before)
})
