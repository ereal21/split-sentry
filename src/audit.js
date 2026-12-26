import { readRows } from './input.js';

function increment(map, k) { map.set(k,(map.get(k)||0)+1); }
const missing = v => v == null || v.trim() === '';
const ordered = xs => [...xs].sort();
function publicSide(s, all, showLabels) {
  const rows=s.rows;
  const nonMissingLabels=[...s.labels.values()].reduce((a,b)=>a+b,0);
  return {
    rows, columns:ordered(s.columns), keyed_rows:s.keyed, distinct_keys:s.keys.size,
    repeated_key_rows:s.keyed-s.keys.size, missing_key_rows:rows-s.keyed,
    missing_by_column:Object.fromEntries(all.map(k=>[k,rows-(s.present.get(k)||0)])),
    ...(s.label!==undefined?{labelled_rows:nonMissingLabels, distinct_labels:s.labels.size,
      ...(showLabels?{label_counts:Object.fromEntries(ordered(s.labels.keys()).map(k=>[k,s.labels.get(k)]))}:{})}:{}),
  };
}
async function scan(path, side, key, label) {
  const s={rows:0,keyed:0,columns:new Set(),present:new Map(),keys:new Map(),labels:new Map(),label};
  for await(const row of readRows(path,side,s.columns)) {
    s.rows++;
    for(const [k,v] of row) if(!missing(v)) increment(s.present,k);
    const y=label===undefined?undefined:row.get(label);
    if(!missing(y)) increment(s.labels,y);
    const parts=key.map(k=>row.get(k));
    if(parts.some(missing)) continue;
    const id=JSON.stringify(parts);
    let entry=s.keys.get(id);
    if (!entry) { entry={count:0,first:s.rows,labels:new Set()}; s.keys.set(id,entry); }
    entry.count++; s.keyed++;
    if(!missing(y)) entry.labels.add(y);
  }
  for(const k of [...key,...(label===undefined?[]:[label])]) {
    if(!s.columns.has(k)) throw new Error(`${side}: a requested key or label column was not present (check spelling or empty input)`);
  }
  return s;
}
export async function audit(trainFile,testFile,{key,label,showLabels=false,exampleLimit=3}={}) {
  if(!Array.isArray(key)||!key.length||key.some(k=>typeof k!=='string'||!k.trim())||new Set(key).size!==key.length)
    throw new Error('provide one or more distinct --key column names');
  if(label!==undefined && (typeof label!=='string'||!label.trim()||key.includes(label)))
    throw new Error('label must be a nonempty column distinct from the keys');
  if(!Number.isInteger(exampleLimit)||exampleLimit<0||exampleLimit>50) throw new Error('example limit must be 0 to 50');
  if(showLabels&&label===undefined) throw new Error('--show-labels needs --label');
  const train=await scan(trainFile,'train',key,label);
  const test=await scan(testFile,'test',key,label);
  const all=ordered(new Set([...train.columns,...test.columns]));
  let shared=0, matching=0, conflicts=0;
  const examples=[];
  for(const [k,b] of test.keys) {
    const a=train.keys.get(k); if(!a)continue;
    shared++; matching+=b.count;
    const conflict=a.labels.size>0 && b.labels.size>0 &&
      (a.labels.size>1 || b.labels.size>1 || [...a.labels][0]!==[...b.labels][0]);
    if(conflict) conflicts++;
    if(examples.length<exampleLimit) examples.push({train_record:a.first,test_record:b.first});
  }
  const left=publicSide(train,all,showLabels), right=publicSide(test,all,showLabels);
  let tv=null;
  if(left.labelled_rows && right.labelled_rows) {
    tv=0;
    for(const k of new Set([...train.labels.keys(),...test.labels.keys()]))
      tv+=Math.abs((train.labels.get(k)||0)/left.labelled_rows-(test.labels.get(k)||0)/right.labelled_rows)/2;
  }
  return {report_version:1,key:[...key],...(label===undefined?{}:{label}),train:left,test:right,
    schema:{train_only:all.filter(k=>!test.columns.has(k)),test_only:all.filter(k=>!train.columns.has(k))},
    overlap:{shared_keys:shared,matching_test_rows:matching,
      rate_of_keyed_test_rows:test.keyed?matching/test.keyed:null,examples},
    ...(label===undefined?{}:{labels:{mixed_label_shared_keys:conflicts,total_variation_distance:tv}})};
}
