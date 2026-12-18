import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {configure_lab} from '../scripts/configure_lab.mjs'

function git(cwd, ...args) {
   return execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', ...args],
      {cwd, encoding: 'utf8', stdio: 'pipe'}).trim()
}

function fixture(t, serviceRepositories = ['fracto-demo']) {
   const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab checkouts '))
   t.after(() => fs.rmSync(dir, {recursive: true, force: true, maxRetries: 5}))
   const root = path.join(dir, 'lab')
   const services = serviceRepositories.map(name => path.join(root, 'servers', name))
   const writer = path.join(dir, 'writer')
   git(dir, 'init', '-q', '-b', 'main', writer)
   fs.mkdirSync(path.join(writer, 'scripts'))
   fs.copyFileSync(new URL('../scripts/repository_inventory.js', import.meta.url), path.join(writer, 'scripts/repository_inventory.js'))
   fs.writeFileSync(path.join(writer, '.gitignore'), 'servers/\n')
   fs.writeFileSync(path.join(writer, 'package.json'), JSON.stringify({type: 'module', fracto: {serviceRepositories}}))
   git(writer, 'add', '.')
   git(writer, 'commit', '-qm', 'base')
   git(dir, 'clone', '-q', writer, root)
   for (const service of services) git(dir, 'clone', '-q', writer, service)
   return {root, service: services[0], services, writer}
}

test('lab setup is local, repeatable, blocks main commits and allows normal fast-forwards', t => {
   const {serviceRepositories} = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).fracto
   const {root, service, services, writer} = fixture(t, serviceRepositories)
   git(root, 'config', 'branch.main.rebase', 'true')
   const standalone = path.join(path.dirname(root), 'configure_lab.mjs')
   fs.copyFileSync(new URL('../scripts/configure_lab.mjs', import.meta.url), standalone)
   execFileSync(process.execPath, [standalone], {cwd: root})
   for (const cwd of [root, ...services]) {
      assert.equal(git(cwd, 'config', '--local', 'pull.ff'), 'only')
      assert.ok(fs.existsSync(path.join(cwd, '.git/hooks/reference-transaction')))
   }
   configure_lab(root)
   const base = git(writer, 'rev-parse', 'HEAD')
   fs.writeFileSync(path.join(writer, 'release.txt'), 'one')
   git(writer, 'add', 'release.txt')
   git(writer, 'commit', '-qm', 'release')
   for (const cwd of [root, service]) {
      assert.equal(git(cwd, 'config', '--local', 'pull.ff'), 'only')
      assert.equal(git(cwd, 'config', '--local', 'branch.main.rebase'), 'false')
      assert.throws(() => git(cwd, 'commit', '--no-verify', '--allow-empty', '-m', 'local'), /Deployment-only/)
      assert.equal(git(cwd, 'rev-parse', 'HEAD'), base)
      git(cwd, 'pull')
      assert.equal(fs.readFileSync(path.join(cwd, 'release.txt'), 'utf8'), 'one')
      assert.equal(git(cwd, 'rev-parse', 'HEAD'), git(writer, 'rev-parse', 'HEAD'))
      assert.throws(() => git(cwd, 'update-ref', 'refs/heads/main', base), /Deployment-only/)
   }
   git(writer, 'commit', '--allow-empty', '-qm', 'another release')
   git(service, 'fetch', '--prune', 'origin')
   git(service, 'merge', '--ff-only', 'origin/main')
   assert.equal(git(service, 'rev-parse', 'HEAD'), git(writer, 'rev-parse', 'HEAD'))
})

test('local history requires explicit backup and remains recoverable after alignment', t => {
   const {root, service, writer} = fixture(t)
   git(service, 'commit', '--allow-empty', '-qm', 'local change')
   const local = git(service, 'rev-parse', 'HEAD')
   assert.throws(() => configure_lab(root), /fracto-demo.*--backup-local/)
   assert.equal(git(service, 'rev-parse', 'HEAD'), local)
   assert.ok(!fs.existsSync(path.join(root, '.git/hooks/reference-transaction')))
   git(writer, 'commit', '--allow-empty', '-qm', 'upstream change')
   configure_lab(root, true)
   assert.equal(git(service, 'rev-parse', 'backup/lab-main-' + local), local)
   assert.equal(git(service, 'rev-parse', 'HEAD'), git(writer, 'rev-parse', 'HEAD'))
   assert.notEqual(git(root, 'rev-parse', 'HEAD'), git(writer, 'rev-parse', 'HEAD'))
})

test('dirty checkouts, foreign hooks and wrong branches stop setup before installation', t => {
   const {root, service} = fixture(t)
   const file = path.join(service, 'untracked')
   fs.writeFileSync(file, 'keep')
   assert.throws(() => configure_lab(root, true), /fracto-demo.*uncommitted/)
   assert.equal(fs.readFileSync(file, 'utf8'), 'keep')
   fs.unlinkSync(file)
   const hook = path.join(service, '.git/hooks/reference-transaction')
   fs.writeFileSync(hook, 'custom')
   assert.throws(() => configure_lab(root), /will not be overwritten/)
   assert.equal(fs.readFileSync(hook, 'utf8'), 'custom')
   fs.unlinkSync(hook)
   git(service, 'switch', '-c', 'other')
   assert.throws(() => configure_lab(root), /Expected main/)
   assert.ok(!fs.existsSync(path.join(root, '.git/hooks/reference-transaction')))
})
