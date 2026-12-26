import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {audit} from '../src/audit.js';
async function files(t,a,b){
  const dir=await mkdtemp(join(tmpdir(),'split-sentry-stream-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const train=join(dir,'a.csv'),holdout=join(dir,'b.jsonl');
  await Promise.all([writeFile(train,a),writeFile(holdout,b)]);return [train,holdout];
}
test('invalid UTF-8 rejected rather than collapsing unrelated keys',async t=>{
  const paths=await files(t,Buffer.from([105,100,10,0xc3,0x28]),'{"id":"ok"}');
  await assert.rejects(audit(...paths,{key:['id']}),e=>e.code==='ERR_ENCODING_INVALID_ENCODED_DATA');
});
test('multi-chunk CSV matches exact Unicode selectors in JSONL',async t=>{
  const key='ž'.repeat(65000)+'😀';
  const paths=await files(t,'id\n"'+key+'"\n',JSON.stringify({id:key}));
  const r=await audit(...paths,{key:['id']});assert.equal(r.overlap.shared_keys,1);
});
test('bulk synthetic split with planted duplicate keys, overlap, and missing IDs',async t=>{
  const a=['id,y'],b=[];
  for(let i=0;i<10000;i++)a.push('k'+(i%9500)+','+(i%2));
  for(let i=0;i<800;i++)b.push(JSON.stringify({id:i%10===0?null:'k'+(9300+i),y:i%2}));
  const paths=await files(t,a.join('\n'),b.join('\n'));
  const r=await audit(...paths,{key:['id'],label:'y'});
  assert.equal(r.train.repeated_key_rows,500);assert.equal(r.test.missing_key_rows,80);
  assert.equal(r.overlap.shared_keys,180);assert.equal(r.overlap.matching_test_rows,180);
  assert.equal(r.overlap.rate_of_keyed_test_rows,0.25);
});
