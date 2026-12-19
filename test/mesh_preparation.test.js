import assert from 'node:assert/strict'
import test from 'node:test'
import path from 'node:path'
import {frozenEvidence} from '../scripts/mesh_m3.mjs'
import {auditIssues, budget, outputMount, qualified, reconcile, verifyRestore} from '../scripts/prepare_mesh.mjs'

test('M3 survey and restore bind absolute Docker host paths even for relative input', () => {
   const dir = path.join('tmp', 'm3-FRACTO-SERVER-1')
   const spec = 'type=bind,src=' + path.resolve(dir) + ',dst=/report'
   assert.deepEqual(outputMount(dir), ['--mount', spec])
   assert.deepEqual(outputMount(path.resolve(dir), true), ['--mount', spec + ',readonly'])
   assert.throws(() => outputMount('tmp/invalid,dir'), /without commas/)
})

const namespace = '6dc74a0dea24f3b04e50e984402c821f'
const sha = 'a'.repeat(64)
const row = (code, sha256 = sha) => ({code, level:code.length, bytes:100, sha256, status:'ready', namespace, receipt:true})
function fixture(ip, level, records) {
   const host = '10.0.0.' + ip
   const inventory = {inventory_epoch:host,revision:1,total:records.length,compressed_bytes:100*records.length}
   const before = {inventory,levels:[level],workers:{active:0,waiting:0},paused:true,targets:[],
      revisions:Object.fromEntries(Array.from({length:7},(_,i)=>['repo'+i,{branch:'main',revision:'1'.repeat(40),dirty:false}]))}
   const state = {server:host, group:'default', index_sha256:sha, generation:'index', operation:false,
      roots:['010'], epoch:host,revision:1,integrity:['ok'],settings:[],levels:[level],outbox:[],targets:{paused:true,targets:[]},
      meshMetadata:50,storage:{'tiles/meshes':{bytes:2000,free:10*1024**3},index:{bytes:100},configuration:{bytes:50}}}
   const report = {info:{host,minimum:0},state,before,after:structuredClone(before),planning:{migrationFits:true,restoreFits:true}}
   const summary = {meta:{epoch:host,revision:1},namespace,layout:'shortcode',samples:[],pending:[],unindexed:[],missing:[],
      bytes:inventory.compressed_bytes,total:records.length}
   return {report, snapshot:{summary,records},issues:[]}
}

test('the live survey flags a changing inventory, paused jobs, intents and undelivered sharing', () => {
   const {report,snapshot} = fixture(98,12,[row('010')])
   assert.deepEqual(auditIssues(report,snapshot),[])
   report.after.inventory.revision++
   report.before.job = true
   report.state.settings.push({enabled:true})
   report.state.outbox.push({state:'pending',leases:1})
   snapshot.summary.pending.push('010')
   const errors = auditIssues(report,snapshot).join(' ')
   for (const pattern of [/changed/,/active/,/sharing enabled/,/unsettled/,/pending intents/]) assert.match(errors,pattern)
})

test('clean regeneration leaves v1 in place and budgets no second copy of generated meshes', () => {
   const {report} = fixture(98,12,[row('010')])
   const fresh = budget(report,100,1024)
   const full = budget(report,100,1024,0,true)
   assert.equal(fresh.retained,0)
   assert.equal(full.retained,100)
   assert.equal(full.copy-fresh.copy,1950)
   assert.equal(fresh.candidate,125000000)
   assert.ok(fresh.restoreFits && fresh.migrationFits)
   assert.equal(budget(report,10000,1024).migrationFits,false)
   assert.throws(()=>budget(report,1,-1))
})

test('comparison tracks non-owner singletons and conflicting hashes without selecting a winner', () => {
   const sets = [fixture(98,12,[row('010'),row('0'.repeat(13))]),
      fixture(182,13,[row('010','f'.repeat(64))]),fixture(194,11,[row('0'.repeat(11))])]
   const exceptions = []
   const result = reconcile(sets, r => exceptions.push(r))
   assert.equal(result.counts.uniqueNonOwner,1)
   assert.equal(result.counts.different,1)
   assert.equal(result.missingRoots.length,31)
   assert.equal(exceptions.find(r=>r.ownerMissing).owner,'10.0.0.182')
   assert.ok(result.holds.some(x=>x.includes('qualification')))
   assert.throws(()=>reconcile(sets.slice(1),()=>{}), /each/)
   assert.throws(()=>reconcile([sets[0],sets[0]],()=>{}), /Duplicate/)
   sets[1].report.state.levels=[12]
   sets[1].report.state.index_sha256='0'.repeat(64)
   const holds = reconcile(sets,()=>{}).holds.join(' ')
   assert.match(holds,/Competing owners/)
   assert.match(holds,/Different index/)
})

test('a metadata restore cannot be mistaken for verified mesh bytes', () => {
   const {snapshot,report} = fixture(194,11,[row('010')])
   const restored = structuredClone(snapshot)
   restored.summary.missing.push('010')
   const state = {...report.state,verified:0}
   verifyRestore(snapshot,restored,state,false)
   assert.throws(()=>verifyRestore(snapshot,restored,state,true), /integrity/)
   restored.summary.missing=[]
   state.verified=1
   verifyRestore(snapshot,restored,state,true)
   restored.records[0].sha256='b'.repeat(64)
   assert.throws(()=>verifyRestore(snapshot,restored,state,true), /differs/)
})

test('qualification requires two pinned raw and gzip results on this installed image', () => {
   const info = {host:'10.0.0.98',image:'sha256:'+sha}
   const rows = [
      ['003','57839136931f8ce1c1615ee7d25a7edd9cf9263dddb032499b4e309c1565f099','095ead668c13a9f50d2c8745f2617a91c1a0bc90e570e93a89233df5b8b863ba',203484],
      ['023','00c8be2ed7ea005604d8672caeee64303cee1edb8891c05e351bc09892abda13','f8b296c379073e39f5666a037ca64fd1f2dbf38ea5727451c3ad00dbef2a66b1',202395],
   ].map(([code,raw_sha256,gzip_sha256,gzip_bytes])=>({code,raw_sha256,gzip_sha256,gzip_bytes,node:'v22',zlib:'1',header:'1f8b08000000000000ff'}))
   const q = {...info,fixture_sha256:'1a4564b7111b2c15797b072f5d996f92af5e1ba09ba2eff9f6529f7d01fbad33',
      reference:false,passed:true,runs:[{passed:true,rows},{passed:true,rows:structuredClone(rows)}]}
   assert.ok(qualified(q,info))
   // The two frozen lab hosts disagree at level 6. Neither that difference
   // nor inactive legacy deliveries should block the first flight level.
   for (const count of [602,590]) {
      const set = fixture(98,12,[row('010')])
      Object.assign(set.report,{info:{...info,minimum:0},qualification:q})
      set.report.state.indexed = {3:1,6:count,12:984602}
      set.report.state.outbox = [{state:'queued',leases:0}]
      set.issues = auditIssues(set.report,set.snapshot)
      assert.deepEqual(set.issues,['unsettled outbox'])
      assert.doesNotThrow(()=>frozenEvidence(set,set.report.info,{repo0:'1'.repeat(40)}))
      set.report.state.outbox[0].leases = 1
      assert.throws(()=>frozenEvidence(set,set.report.info,{}))
   }
   assert.ok(!qualified(q,{...info,image:'other'}))
   q.runs[1].rows[0].gzip_bytes++
   assert.ok(!qualified(q,info))
})
