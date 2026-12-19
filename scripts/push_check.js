import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'
import {repository_inventory} from './repository_inventory.js'

const ROOT = path.resolve(import.meta.dirname, '..')

export function git(directory, ...args) {
   return execFileSync('git', ['-C', directory, ...args], {encoding: 'utf8'}).trim()
}

export function revisions(root) {
   return Object.fromEntries(repository_inventory(root).map(({name, directory}) => {
      if (!fs.existsSync(path.join(directory, '.git')) || git(directory, 'rev-parse', '--show-prefix'))
         throw new Error('Missing separate checkout for ' + name)
      if (git(directory, 'status', '--porcelain', '--untracked-files=normal'))
         throw new Error('Commit or stash changes in ' + name + ' before verification')
      return [name, git(directory, 'rev-parse', 'HEAD')]
   }))
}

export function verify_sources(root, expected) {
   if (!isDeepStrictEqual(revisions(root), expected))
      throw new Error('Repository revisions differ from the verified set')
}

export function checked_ref(commits) {
   const pairs = Object.keys(commits).sort().map(name => [name, commits[name]])
   return 'refs/tags/fracto-checked/' + createHash('sha256').update(JSON.stringify(pairs)).digest('hex')
}

export function main_remote({directory, name}) {
   const upstream = git(directory, 'rev-parse', '--abbrev-ref', '@{upstream}')
   if (git(directory, 'branch', '--show-current') !== 'main' || !upstream.endsWith('/main'))
      throw new Error(name + ': expected main tracking remote main, found ' + upstream)
   return upstream.slice(0, -5)
}

export function confirm_main(root, commits, require_marker = true) {
   const marker = checked_ref(commits)
   let marked = false
   for (const repo of repository_inventory(root)) {
      const {directory, name} = repo
      const refs = ['refs/heads/main']
      if (name === 'fracto' && require_marker) refs.push(marker)
      const listing = git(directory, 'ls-remote', '--refs', main_remote(repo), ...refs)
      const tips = new Map(listing.split(/\r?\n/).map(line => line.split('\t').reverse()))
      if (tips.get(refs[0]) !== commits[name])
         throw new Error(`${name}: local ${commits[name]} differs from remote main ${tips.get(refs[0]) || 'missing'}`)
      if (name === 'fracto') marked = tips.get(marker) === commits.fracto
   }
   if (require_marker && !marked)
      throw new Error('No successful coordinated push for these revisions. Finish npm run push:repos and update again. ' +
         JSON.stringify(commits))
}

export function check_workspace(root, before) {
   const env = {...process.env}
   // Test fixtures create their own local remotes. They must never publish events.
   for (const key of Object.keys(env)) if (/^FRACTO_((RUNTIME|LISTENER)_|AUTO_DEPLOY$)/i.test(key)) delete env[key]
   if (process.env.FRACTO_RUNTIME_PUBLISHER) env.FRACTO_EXPECT_GATE_NODE = process.versions.node
   execFileSync('npm', ['run', 'check:push'], {cwd: root, stdio: 'inherit', env, shell: process.platform === 'win32'})
   verify_sources(root, before)
}

export function install_hooks(root) {
   const hooks = repository_inventory(root).map(({directory, name}) => {
      if (!fs.existsSync(path.join(directory, '.git'))) throw new Error('Missing checkout for ' + name)
      if (/^core\.hookspath$/mi.test(git(directory, 'config', '--list', '--name-only')))
         throw new Error('Existing core.hooksPath in ' + name + ' requires manual integration')
      const file = git(directory, 'rev-parse', '--path-format=absolute', '--git-path', 'hooks/pre-push')
      const body = '#!/bin/sh\nset -eu\nunset $(git rev-parse --local-env-vars)\nexec node ' +
         (name === 'fracto' ? '' : '../../') + 'scripts/push_check.js check\n'
      if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') !== body)
         throw new Error('Preserving existing hook at ' + file + '. Chain scripts/push_check.js check manually.')
      return {file, body}
   })
   for (const {file, body} of hooks) {
      fs.mkdirSync(path.dirname(file), {recursive: true})
      if (!fs.existsSync(file)) fs.writeFileSync(file, body, {flag: 'wx', mode: 0o755})
      fs.chmodSync(file, 0o755)
   }
   console.log('Installed pre-push checks in ' + hooks.length + ' repositories.')
}

export function check_push(root, cwd, input) {
   if (!input.trim()) return
   const before = revisions(root)
   const head = git(cwd, 'rev-parse', 'HEAD')
   for (const line of input.trim().split(/\r?\n/).filter(Boolean)) {
      const [, oid, destination] = line.split(' ')
      if (!/^[a-f0-9]{40,64}$/.test(oid)) throw new Error('Invalid push input')
      if (/^0+$/.test(oid)) continue
      const commit = git(cwd, 'rev-parse', oid + '^{commit}')
      if (destination.startsWith('refs/tags/fracto-checked/') &&
          (destination !== checked_ref(before) || oid !== before.fracto))
         throw new Error('Incorrect coordinated push marker')
      if (commit !== head) {
         if (!destination.startsWith('refs/tags/'))
            throw new Error('Check out the commit being pushed so npm run check tests that commit')
         git(cwd, 'merge-base', '--is-ancestor', commit, head)
      }
   }
   if (process.env.FRACTO_PUSH_SET) {
      if (process.env.FRACTO_PUSH_SET !== checked_ref(before))
         throw new Error('Workspace changed during coordinated push')
      return
   }
   check_workspace(root, before)
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
   try {
      if (process.argv[2] === 'install') install_hooks(ROOT)
      else if (process.argv[2] === 'check') check_push(ROOT, process.cwd(), fs.readFileSync(0, 'utf8'))
      else throw new Error('Expected install or check')
   } catch (error) { console.error(error.message); process.exitCode = 1 }
}
