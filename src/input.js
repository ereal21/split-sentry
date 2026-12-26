/** Input adapters. Both formats yield flat Maps so user-supplied field names are safe. */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { extname } from 'node:path';

function bad(side, line, msg) { return new Error(`${side}, line ${line}: ${msg}`); }
function scalar(value, side, line) {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return String(value);
  if (typeof value === 'number' && Number.isFinite(value)
      && (!Number.isInteger(value) || Number.isSafeInteger(value))) return String(value);
  throw bad(side, line, 'expected flat scalar values; quote long numeric IDs as strings');
}
async function* lines(path) {
  // Strict decoding avoids treating two invalid byte sequences as the same key.
  const source = createReadStream(path);
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const stream = Readable.from((async function* () {
    for await (const bytes of source) yield decoder.decode(bytes, {stream:true});
    const tail=decoder.decode(); if(tail) yield tail;
  })());
  const reader = createInterface({input: stream, crlfDelay: Infinity});
  try { yield* reader; }
  finally { reader.close(); stream.destroy(); source.destroy(); }
}
async function* jsonRows(path, side, columns) {
  let n = 0;
  for await (let line of lines(path)) {
    n++;
    if (n === 1) line = line.replace(/^\uFEFF/, '');
    if (line.trim() === '') continue;
    let obj;
    try { obj = JSON.parse(line); } catch { throw bad(side, n, 'invalid JSON object'); }
    if (!obj || Array.isArray(obj) || typeof obj !== 'object') throw bad(side, n, 'expected a JSON object');
    const row = new Map();
    for (const [k,v] of Object.entries(obj)) {
      if (!k || !k.trim()) throw bad(side,n,'blank field name');
      columns.add(k); row.set(k,scalar(v,side,n));
    }
    yield row;
  }
}
// State machine retains one logical record and supports doubled quotes across lines.
async function* csvRows(path, side, columns, delim) {
  let n=0, header, fields=[], value='', mode='bare', start=0;
  for await (let line of lines(path)) {
    n++;
    if (n===1) line=line.replace(/^\uFEFF/, '');
    if (mode!=='quoted') { if (line==='') continue; start=n; }
    else value+='\n';
    for (const c of line) {
      if (mode==='quoted') {
        if (c==='"') mode='after'; else value+=c;
      } else if (c===delim) { fields.push(value); value=''; mode='bare'; }
      else if (mode==='after') {
        if (c==='"') { value+='"'; mode='quoted'; }
        else throw bad(side,n,'unexpected text after closing quote');
      } else if(c==='"') {
        if(value!=='') throw bad(side,n,'quote inside unquoted field');
        mode='quoted';
      } else value+=c;
    }
    if(mode==='quoted') continue;
    fields.push(value); value=''; mode='bare';
    if (!header) {
      header=fields;
      for(const field of header) {
        if(!field.trim() || columns.has(field)) throw bad(side,start,'blank or duplicate header');
        columns.add(field);
      }
    } else {
      if(fields.length!==header.length) throw bad(side,start,`expected ${header.length} fields, found ${fields.length}`);
      yield new Map(header.map((k,i)=>[k,fields[i]]));
    }
    fields=[];
  }
  if(mode==='quoted') throw bad(side,start,'unclosed quoted field');
}
export function readRows(path, side, columns) {
  const ext=extname(path).toLowerCase();
  if (ext==='.csv'||ext==='.tsv') return csvRows(path,side,columns,ext==='.tsv'?'\t':',');
  if (ext==='.jsonl'||ext==='.ndjson') return jsonRows(path,side,columns);
  throw new Error(`${side}: expected a .csv, .tsv, .jsonl or .ndjson file`);
}
