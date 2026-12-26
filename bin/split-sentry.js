#!/usr/bin/env node
import {audit} from '../src/audit.js';
import {readFileSync} from 'node:fs';
const version=JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;
const help=`split-sentry TRAIN TEST --key COLUMN [--key COLUMN ...] [options]

Audit train/test splits locally. Formats: .csv, .tsv, .jsonl, .ndjson.
--key COLUMN       Shared entity identifier or feature (repeat for a composite).
--label COLUMN     Check label distributions and conflicting shared-key labels.
--show-labels      Include distinct label values/counts in JSON (opt-in).
--format text|json Select output format (default: text).
--examples 0..50   Show first N matching record locations, not raw keys (default: 3).
--fail-on-overlap  Exit 1 for any shared non-missing key, useful in CI.
--version          Print version.
--help             Show usage.
Exit 0: valid audit; 1: overlap with gate enabled; 2: usage/input error.`;
const percent=x=>x==null?'n/a':(x*100).toFixed(1)+'%';
const escape=x=>JSON.stringify(x).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
function pretty(r){
  const out=['Split Sentry | train/test audit','Key: '+r.key.map(escape).join(' + ')];
  for(const name of ['train','test']){
    const s=r[name]; out.push(`${name}: ${s.rows} rows, ${s.distinct_keys} distinct keys, ${s.repeated_key_rows} repeated key rows, ${s.missing_key_rows} missing key rows`);
    const miss=Object.entries(s.missing_by_column).filter(([,n])=>n>0);
    if(miss.length)out.push('  missing: '+miss.map(([k,n])=>escape(k)+'='+n).join(', '));
  }
  out.push(`Overlap: ${r.overlap.shared_keys} shared keys; ${r.overlap.matching_test_rows}/${r.test.keyed_rows} keyed test rows (${percent(r.overlap.rate_of_keyed_test_rows)})`);
  if(r.overlap.examples.length)out.push('  first record pairs (train:test): '+r.overlap.examples.map(x=>x.train_record+':'+x.test_record).join(', '));
  if(r.schema.train_only.length||r.schema.test_only.length)
    out.push('Schema differences: train only ['+r.schema.train_only.map(escape).join(', ')+']; test only ['+r.schema.test_only.map(escape).join(', ')+']');
  if(r.labels)out.push(`Labels: ${r.labels.mixed_label_shared_keys} shared keys with mixed labels; distribution distance (TV): ${r.labels.total_variation_distance?.toFixed(4)??'n/a'}`);
  return out.join('\n');
}
function parse(args) {
  const pos=[], seen=new Set(), opt={key:[],format:'text',fail:false};
  for(let i=0;i<args.length;i++){
    const a=args[i];
    if(a==='--'){pos.push(...args.slice(i+1));break;}
    if(!a.startsWith('-')){pos.push(a);continue;}
    if(!['--key','--label','--examples','--format','--show-labels','--fail-on-overlap'].includes(a))throw new Error('unknown option; use --help');
    if(a!=='--key'&&seen.has(a))throw new Error('each option other than --key may appear only once');
    seen.add(a);
    if(a==='--show-labels'){opt.showLabels=true;continue;}
    if(a==='--fail-on-overlap'){opt.fail=true;continue;}
    const v=args[++i];if(v===undefined||v.startsWith('--'))throw new Error(a+' requires a value');
    if(a==='--key')opt.key.push(v);
    if(a==='--label')opt.label=v;
    if(a==='--examples'){if(!/^\d+$/.test(v))throw new Error('example limit must be 0 to 50'); opt.exampleLimit=Number(v);}
    if(a==='--format'){if(!['text','json'].includes(v))throw new Error('--format must be text or json');opt.format=v;}
  }
  if(pos.length!==2)throw new Error('expected two input files; use --help');
  if(opt.showLabels&&opt.format!=='json')throw new Error('--show-labels requires --format json');
  return [pos,opt];
}
try {
  const args=process.argv.slice(2);
  if(args.length===1 && args[0]==='--version') console.log(version);
  else if(args.length===1 && ['--help','-h'].includes(args[0]))console.log(help);
  else {
    const [[train,test],opt]=parse(args);
    const r=await audit(train,test,opt);
    console.log(opt.format==='json'?JSON.stringify(r,null,2):pretty(r));
    if(opt.fail&&r.overlap.shared_keys)process.exitCode=1;
  }
} catch(err) {
  // OS errors can include the user's absolute path. Do not copy it to shared logs.
  console.error('split-sentry: '+(err.code?'input error ('+err.code+')':err.message));
  process.exitCode=2;
}
