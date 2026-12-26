import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {audit} from '../src/audit.js';

const cli=fileURLToPath(new URL('../bin/split-sentry.js',import.meta.url));
const file=name=>fileURLToPath(new URL('../examples/'+name,import.meta.url));
async function pair(t, a, b, e1='csv',e2='csv'){
  const p=await mkdtemp(join(tmpdir(),'split-sentry-'));
  t.after(()=>rm(p,{recursive:true,force:true}));
  const d=[join(p,'train.'+e1),join(p,'test.'+e2)];
  await Promise.all(d.map((path,i)=>writeFile(path,i?b:a)));
  return d;
}
test('example: leakage, repeats, missing values, mixed labels and drift',async()=>{
  const r=await audit(file('train.csv'),file('test.jsonl'),{key:['sample'],label:'label'});
  assert.equal(r.train.rows,5);assert.equal(r.train.repeated_key_rows,1);
  assert.equal(r.train.missing_by_column.color,1);assert.equal(r.test.missing_by_column.color,0);
  assert.deepEqual(r.overlap,{shared_keys:1,matching_test_rows:1,rate_of_keyed_test_rows:1/3,examples:[{train_record:3,test_record:1}]});
  assert.equal(r.labels.mixed_label_shared_keys,1);assert.ok(Math.abs(r.labels.total_variation_distance-7/15)<1e-10);
  assert(!('label_counts' in r.train));assert(!JSON.stringify(r).includes('s-03'));
});
test('quoted, UTF-8 BOM, multiline, CRLF and doubled quotes',async t=>{
  const d=await pair(t,'\uFEFFid,desc\r\n"dog,\r\n""cat""",hi\r\n','{"id":"dog,\\n\\"cat\\"","desc":null}\n','csv','jsonl');
  const r=await audit(...d,{key:['id']});assert.equal(r.overlap.shared_keys,1);assert.equal(r.test.missing_by_column.desc,1);
});
test('composite boundaries stay distinct; repeated matching test rows count separately',async t=>{
  const d=await pair(t,'a,b\na|b,c\n','a,b\na,b|c\na|b,c\na|b,c\n');
  const r=await audit(...d,{key:['a','b']});
  assert.equal(r.overlap.shared_keys,1);assert.equal(r.overlap.matching_test_rows,2);assert.equal(r.test.repeated_key_rows,1);
});
test('case/space preserved, missing key excluded from denominator',async t=>{
  const d=await pair(t,'id\nCat\n','id\ncat\n Cat\n""\nCat\n');
  const r=await audit(...d,{key:['id']});assert.equal(r.overlap.rate_of_keyed_test_rows,1/3);
  assert.equal(r.test.missing_key_rows,1);
});
test('sparse JSON properties and schema differences',async t=>{
  const d=await pair(t,'{"id":"1","x":false}\n{"id":"2","y":0}\n','id\tz\n1\t1\n','jsonl','tsv');
  const r=await audit(...d,{key:['id']});
  assert.deepEqual(r.schema,{train_only:['x','y'],test_only:['z']});
  assert.deepEqual(r.train.missing_by_column,{id:0,x:1,y:1,z:2});
});
test('label missing and no comparable distribution',async t=>{
  const d=await pair(t,'id,y\n1,\n','id,y\n1,green\n');
  const r=await audit(...d,{key:['id'],label:'y'});assert.equal(r.labels.total_variation_distance,null);
  assert.equal(r.labels.mixed_label_shared_keys,0);
});
test('mixed-label definition includes conflicting occurrences within an overlapping entity',async t=>{
  const d=await pair(t,'id,y\n1,a\n1,b\n','id,y\n1,a\n');
  const r=await audit(...d,{key:['id'],label:'y',showLabels:true});
  assert.equal(r.labels.mixed_label_shared_keys,1);assert.deepEqual(r.train.label_counts,{a:1,b:1});
});
test('empty header-only test set returns null rate',async t=>{
  const d=await pair(t,'id\n1\n','id\n');
  const r=await audit(...d,{key:['id']});assert.equal(r.test.rows,0);assert.equal(r.overlap.rate_of_keyed_test_rows,null);
});
test('hostile column names are plain data',async t=>{
  const d=await pair(t,'__proto__,constructor\nx,value\n','{"__proto__":"x","constructor":null}\n','csv','jsonl');
  const r=await audit(...d,{key:['__proto__']});assert.equal(r.overlap.shared_keys,1);
  assert.equal(r.test.missing_by_column.constructor,1);assert.equal(r.test.missing_by_column.__proto__,0);
});
for (const [name,text,ext,message] of [
  ['unclosed CSV quote','id\n"unterminated','csv',/unclosed/],
  ['trailing characters after quote','id\n"foo"z','csv',/closing quote/],
  ['quote inside field','id\nx"z','csv',/inside unquoted/],
  ['short row','id,z\n1','csv',/expected 2/],
  ['duplicate header','id,id\n1,2','csv',/duplicate header/],
  ['empty header','id,\n1,2','csv',/blank/],
  ['invalid JSON','not json OR PERSONAL_VALUE','jsonl',/invalid JSON/],
  ['non-object JSON','["value"]','jsonl',/JSON object/],
  ['nested JSON','{"id":{"a":1}}','jsonl',/flat scalar/],
  ['unsafe numeric ID','{"id":99999999999999999}','jsonl',/quote long/],
  ['missing key column','wrong\n1','csv',/not present/],
])test(name,async t=>{
  const d=await pair(t,text,'id\n1',ext);
  await assert.rejects(audit(...d,{key:['id']}),e=>message.test(e.message)&&!e.message.includes('PERSONAL_VALUE'));
});
test('bounded record examples omit raw content',async t=>{
  const d=await pair(t,'id\na\nb\nc','id\nc\nb\na');
  const r=await audit(...d,{key:['id'],exampleLimit:1});assert.deepEqual(r.overlap.examples,[{train_record:3,test_record:1}]);
});
test('invalid selectors and options rejected',async()=>{
  for(const opt of [{},{key:['x','x']},{key:['']},{key:['x'],label:'x'},{key:['x'],exampleLimit:51},{key:['x'],showLabels:true}])
    await assert.rejects(audit('a.csv','b.csv',opt));
});
test('CLI reports deterministic JSON and overlap gate exit 1; input unchanged',async()=>{
  const a=file('train.csv'),b=file('test.jsonl'), before=await readFile(a);
  const c=spawnSync(process.execPath,[cli,a,b,'--key','sample','--fail-on-overlap','--format','json'],{encoding:'utf8'});
  assert.equal(c.status,1,c.stderr);assert.equal(JSON.parse(c.stdout).train.rows,5);assert.deepEqual(await readFile(a),before);
});
test('CLI clean inputs exit 0 with gate; reports no raw IDs',async t=>{
  const d=await pair(t,'id\nsecret-A','id\nsecret-B');
  const c=spawnSync(process.execPath,[cli,...d,'--key','id','--fail-on-overlap'],{encoding:'utf8'});
  assert.equal(c.status,0,c.stderr);assert.match(c.stdout,/0 shared keys/);assert(!c.stdout.includes('secret-'));
});
test('CLI --help and bad input exit codes',()=>{
  let c=spawnSync(process.execPath,[cli,'--help'],{encoding:'utf8'});assert.equal(c.status,0);assert.match(c.stdout,/Exit 0/);
  c=spawnSync(process.execPath,[cli,'missing.csv','missing.csv','--key','id'],{encoding:'utf8'});assert.equal(c.status,2);assert.match(c.stderr,/input error/);
  c=spawnSync(process.execPath,[cli,'--nope'],{encoding:'utf8'});assert.equal(c.status,2);assert.match(c.stderr,/unknown option/);
});
