import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {isDeepStrictEqual} from 'node:util'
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
   const before = revisions(root)
   const head = git(cwd, 'rev-parse', 'HEAD')
   for (const line of input.trim().split(/\r?\n/).filter(Boolean)) {
      const [, oid] = line.split(' ')
      if (!/^[a-f0-9]{40,64}$/.test(oid)) throw new Error('Invalid push input')
      if (!/^0+$/.test(oid) && git(cwd, 'rev-parse', oid + '^{commit}') !== head)
         throw new Error('Check out the commit being pushed so npm run check tests that commit')
   }
   execFileSync('npm', ['run', 'check'], {cwd: root, stdio: 'inherit', shell: process.platform === 'win32'})
   verify_sources(root, before)
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
   try {
      if (process.argv[2] === 'install') install_hooks(ROOT)
      else if (process.argv[2] === 'check') check_push(ROOT, process.cwd(), fs.readFileSync(0, 'utf8'))
      else throw new Error('Expected install or check')
   } catch (error) { console.error(error.message); process.exitCode = 1 }
}
