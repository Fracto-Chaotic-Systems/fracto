import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawnSync} from 'node:child_process'
import {git, install_hooks, checked_ref, revisions} from '../scripts/push_check.js'
import {build_local, compare_hosts, verify_main, verify_tag, ready} from '../scripts/production_release.js'

import {coordinated_push, milestone_prefix} from '../scripts/push_repositories.js'

// Direct test runs may inherit the real publisher settings from a lab account.
for (const name of Object.keys(process.env))
   if (/^FRACTO_((RUNTIME|LISTENER)_|AUTO_DEPLOY$)/i.test(name)) delete process.env[name]

function workspace(t, count = 1) {
   const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fracto release '))
   t.after(() => fs.rmSync(temp, {recursive: true, force: true, maxRetries: 5}))
   const root = path.join(temp, 'source')
   const service = path.join(root, 'servers', 'fracto-demo')
   const services = Array.from({length: count}, (_, i) => i ? service + i : service)
   for (const dir of services) {
      fs.mkdirSync(dir, {recursive: true})
      fs.writeFileSync(path.join(dir, 'app.js'), 'export default ' + JSON.stringify(path.basename(dir)))
   }
   fs.mkdirSync(path.join(root, 'scripts'))
   for (const file of ['push_check.js', 'repository_inventory.js', 'write_build_info.js'])
      fs.copyFileSync(new URL('../scripts/' + file, import.meta.url), path.join(root, 'scripts', file))
   fs.writeFileSync(path.join(root, '.gitignore'), 'servers/\nbuild-info.json\nprivate\n')
   fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
      type: 'module', fracto: {serviceRepositories: services.map(dir => path.basename(dir))},
      scripts: {'check:push': 'node check.cjs'},
   }))
   fs.writeFileSync(path.join(root, 'check.cjs'),
      "require('fs').appendFileSync('private', 'checked'); if (process.env.FAIL_FIXTURE || process.env.FRACTO_AUTO_DEPLOY) process.exit(3)")
   for (const cwd of [root, ...services]) {
      git(cwd, 'init', '-q', '-b', 'main')
      git(cwd, 'add', '.')
      git(cwd, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '-qm', 'initial')
   }
   return {root, service, services, output: path.join(temp, 'release'), remote: path.join(temp, 'remote')}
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

function paired(t, count) {
   const fixture = workspace(t, count)
   const {root, services, remote} = fixture
   for (const cwd of [root, ...services]) {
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
   await coordinated_push(root, 'mesh-preparedness')
   await coordinated_push(root, 'mesh-preparedness') // Already published, no new tests or writes.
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

test('failed coordinated gate leaves every remote unchanged', async t => {
   const {root, service} = paired(t)
   fs.writeFileSync(path.join(root, 'check.cjs'), 'process.exit(1)')
   git(root, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '-qam', 'break checks')
   const remote_heads = () => [root, service].map(cwd => git(cwd, 'ls-remote', 'origin', 'refs/heads/main'))
   const before = remote_heads()
   await assert.rejects(() => coordinated_push(root, 'mesh-preparedness'), /check:push/)
   assert.deepEqual(remote_heads(), before)
   for (const dir of [root, service]) {
      assert.equal(git(dir, 'tag', '-l'), '')
      assert.equal(git(dir, 'ls-remote', 'origin', 'refs/tags/*'), '')
   }
})

test('all seven repositories share one version per set, including unchanged repos and retries', async t => {
   const {root, services, remote} = paired(t, 6)
   const dirs = [...services, root]
   const check = (version, heads) => {
      for (const [i, dir] of dirs.entries()) {
         const ref = 'refs/tags/milestone/mesh-preparedness-v' + version
         assert.equal(git(dir, 'rev-parse', ref), heads[i])
         assert.equal(git(remote + path.basename(dir), 'rev-parse', ref), heads[i])
      }
   }
   const heads = () => dirs.map(dir => git(dir, 'rev-parse', 'HEAD'))
   const first = heads()
   await assert.rejects(() => coordinated_push(root), /Supply one lowercase milestone topic/)
   await coordinated_push(root, 'mesh-preparedness')
   check(1, first)
   git(services[3], '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '--allow-empty', '-qm', 'service only')
   const second = heads()
   // Simulate a remote refusing the second release partway through.
   const broken = remote + path.basename(services[3])
   git(broken, 'config', 'receive.hideRefs', 'refs/tags/milestone/mesh-preparedness-v2')
   const marker = checked_ref(revisions(root))
   const saved = process.exitCode
   try {
      await assert.rejects(() => coordinated_push(root, 'mesh-preparedness'), /git push/)
   } finally {
      process.exitCode = saved
      git(broken, 'config', '--unset', 'receive.hideRefs')
   }
   // Some Git servers filter hidden refs before committing the remaining
   // atomic transaction. Exercise recovery even if main already advanced.
   assert.equal(git(broken, 'tag', '-l', 'milestone/mesh-preparedness-v2'), '')
   assert.equal(git(root, 'tag', '-l', 'milestone/mesh-preparedness-v2'), '')
   assert.ok([first[3], second[3]].includes(git(broken, 'rev-parse', 'main')))
   assert.equal(git(root, 'ls-remote', 'origin', marker), '')
   assert.equal(git(services[0], 'ls-remote', 'origin', 'refs/tags/milestone/mesh-preparedness-v2').split('\t')[0], first[0])
   await coordinated_push(root, 'mesh-preparedness')
   check(1, first)
   check(2, second)
   assert.equal(git(root, 'ls-remote', 'origin', marker), second.at(-1) + '\t' + marker)
   assert.ok((await coordinated_push(root, 'mesh-preparedness')).every(r => !r.commits && !r.tags))
   assert.equal(fs.readFileSync(path.join(root, 'private'), 'utf8'), 'checked'.repeat(3))
})

test('conflicting version tags stop the entire plan before checks or branch updates', async t => {
   const {root, service} = paired(t)
   const tag = 'milestone/mesh-preparedness-v1'
   git(root, 'tag', tag, 'HEAD~1')
   await assert.rejects(() => coordinated_push(root, 'mesh-preparedness'), /conflicting local tag/)
   git(root, 'tag', '-d', tag)
   const origin = git(service, 'remote', 'get-url', 'origin')
   git(origin, 'tag', tag, 'main')
   await assert.rejects(() => coordinated_push(root, 'mesh-preparedness'), /conflicting .* tag/)
   assert.equal(git(origin, 'rev-parse', 'main'), git(service, 'rev-parse', 'HEAD~1'))
   assert.equal(git(root, 'ls-remote', '--tags', 'origin'), '')
   assert.ok(!fs.existsSync(path.join(root, 'private')))
})

test('feature pushes preserve manual milestones without generating releases', async t => {
   const {root, service} = paired(t)
   for (const dir of [root, service]) {
      git(dir, 'switch', '-qc', 'feature')
      git(dir, 'push', '-u', 'origin', 'feature')
   }
   git(root, 'tag', 'milestone/feature-v1')
   await assert.rejects(() => coordinated_push(root, 'mesh-preparedness'), /require main/)
   await coordinated_push(root)
   for (const dir of [root, service])
      assert.doesNotMatch(git(dir, 'ls-remote', '--tags', 'origin'), /mesh-preparedness-v|fracto-checked/)
   assert.match(git(root, 'ls-remote', '--tags', 'origin'), /milestone\/feature-v1/)
})

test('lab milestones use the highest numeric release and ignore unrelated milestones', async t => {
   const {root, service, remote} = paired(t)
   for (const dir of [root, service]) {
      const origin = remote + path.basename(dir)
      for (const tag of ['milestone/mesh-preparedness-v9', 'milestone/mesh-preparedness-v10', 'milestone/server-config-v99'])
         git(origin, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'tag', '-a', tag, '-m', tag, 'main')
   }
   await coordinated_push(root, 'mesh-preparedness')
   for (const dir of [root, service]) {
      const origin = remote + path.basename(dir)
      assert.equal(git(origin, 'rev-parse', 'refs/tags/milestone/mesh-preparedness-v11'), git(dir, 'rev-parse', 'HEAD'))
      assert.equal(git(origin, 'cat-file', '-t', 'milestone/mesh-preparedness-v10'), 'tag')
   }
   git(root, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', 'commit', '--allow-empty', '-qm', 'new topic')
   await coordinated_push(root, 'flight-controls')
   for (const dir of [root, service])
      assert.equal(git(remote + path.basename(dir), 'rev-parse', 'refs/tags/milestone/flight-controls-v1'), git(dir, 'rev-parse', 'HEAD'))
})

test('topics are explicit and cannot supply a ref or preselect a version', () => {
   assert.equal(milestone_prefix('mesh-preparedness'), 'milestone/mesh-preparedness-v')
   for (const invalid of [undefined, '', 'mesh preparedness', 'Mesh', 'milestone/x', 'x-v3', '-x', 'x..y', 'x:main'])
      assert.throws(() => milestone_prefix(invalid), /milestone topic/)
})
