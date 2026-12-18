import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'

// A copy in %TEMP% can configure the current checkout before its first update.
const cli = process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename
const rootDirectory = cli ? process.cwd() : path.resolve(import.meta.dirname, '..')
const {repository_inventory} = await import(pathToFileURL(path.join(rootDirectory, 'scripts/repository_inventory.js')))

// Git invokes this for commit, merge, cherry-pick and direct ref updates, even
// when a client bypasses pre-commit hooks. Fetch updates remote refs separately.
const guard = `#!/bin/sh
# Fracto deployment-only main
[ "$1" = prepared ] || exit 0
while read -r old new ref; do
   [ "$ref" = refs/heads/main ] || continue
   [ "$old" = "$new" ] && continue
   upstream=$(git rev-parse --verify 'main@{upstream}') || exit 1
   if [ "$new" != "$upstream" ] || ! git merge-base --is-ancestor "$old" "$new"; then
      echo "Deployment-only checkout: main may only fast-forward to its fetched upstream. Commit on the development machine." >&2
      exit 1
   fi
done
exit 0
`

const settings = {
   'pull.ff': 'only',
   'merge.ff': 'only',
   'pull.rebase': 'false',
   'branch.main.rebase': 'false',
   'push.default': 'nothing',
}

function inspect({name, directory}) {
   const git = (...args) => execFileSync('git', ['-C', directory, ...args], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
   }).trim()
   const gitPath = file => path.join(directory, '.git', file)
   if (!fs.statSync(path.join(directory, '.git'), {throwIfNoEntry: false})?.isDirectory() ||
       git('worktree', 'list', '--porcelain').split(/^worktree /m).length !== 2)
      throw new Error('Expected an independent checkout without linked worktrees')
   if (git('branch', '--show-current') !== 'main' ||
       git('config', '--get', 'branch.main.merge') !== 'refs/heads/main')
      throw new Error('Expected main tracking remote main')
   const remote = git('config', '--get', 'branch.main.remote')
   const upstream = 'refs/remotes/' + remote + '/main'
   if (remote === '.' || git('rev-parse', '--symbolic-full-name', '@{upstream}') !== upstream)
      throw new Error('Expected a remote main upstream')
   const head = git('rev-parse', 'HEAD')
   const checkClean = () => {
      if (git('status', '--porcelain', '--untracked-files=normal') || git('rev-parse', 'HEAD') !== head ||
          git('branch', '--show-current') !== 'main' ||
          ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-apply', 'rebase-merge', 'sequencer']
             .some(file => fs.existsSync(gitPath(file))))
         throw new Error('Checkout changed, has uncommitted files or has an unfinished Git operation')
   }
   checkClean()
   if (/^core\.hookspath$/mi.test(git('config', '--list', '--name-only')))
      throw new Error('Custom core.hooksPath found. Preserve existing hooks and integrate manually.')
   const hook = gitPath('hooks/reference-transaction')
   if (fs.existsSync(hook) && fs.readFileSync(hook, 'utf8') !== guard)
      throw new Error('Existing reference-transaction hook will not be overwritten')
   return {name, git, checkClean, remote, upstream, head, hook}
}

export function configure_lab(root, backupLocal = false) {
   const repos = repository_inventory(root).map(repo => {
      try { return inspect(repo) }
      catch (error) { throw new Error(repo.name + ': ' + error.message) }
   })
   // Refresh only remote-tracking refs. A normal behind checkout stays at its
   // current revision until the usual coordinated cold boot updates it.
   for (const repo of repos) {
      const {name, git, remote, upstream} = repo
      console.log(name + ': checking ' + remote + '/main')
      git('fetch', '--no-tags', remote, 'refs/heads/main:' + upstream)
      repo.target = git('rev-parse', upstream)
      repo.ahead = Number(git('rev-list', '--count', repo.target + '..' + repo.head))
      if (repo.ahead) console.log(name + ': ' + repo.ahead + ' local commit(s) at ' + repo.head)
   }
   const affected = repos.filter(repo => repo.ahead)
   if (affected.length && !backupLocal)
      throw new Error('Unpublished commits in ' + affected.map(repo => repo.name).join(', ') +
         '. Review them or rerun with --backup-local to preserve them and align main.')
   for (const {name, git, head} of affected) {
      const backup = 'backup/lab-main-' + head
      if (!git('branch', '--list', backup)) git('branch', '--no-track', backup, head)
      if (git('rev-parse', 'refs/heads/' + backup) !== head)
         throw new Error(name + ': conflicting backup branch ' + backup)
      console.log(name + ': saved ' + backup)
   }
   for (const {git, checkClean, target} of affected) {
      checkClean()
      git('reset', '--keep', target)
   }
   for (const {name, git, hook} of repos) {
      fs.mkdirSync(path.dirname(hook), {recursive: true})
      if (!fs.existsSync(hook)) fs.writeFileSync(hook, guard, {flag: 'wx', mode: 0o755})
      fs.chmodSync(hook, 0o755)
      for (const [key, value] of Object.entries(settings)) {
         git('config', '--local', '--replace-all', key, value)
         if (git('config', '--get', key) !== value) throw new Error(name + ': ineffective ' + key)
      }
      console.log(name + ': deployment-only main configured')
   }
   console.log('Configured ' + repos.length + ' lab checkouts. Use the normal cold boot to update.')
}

if (cli) {
   try {
      if (process.argv.slice(2).some(arg => arg !== '--backup-local'))
         throw new Error('Usage: npm run lab:configure [-- --backup-local]')
      configure_lab(rootDirectory, process.argv.includes('--backup-local'))
   } catch (error) { console.error(error.message); process.exitCode = 1 }
}
