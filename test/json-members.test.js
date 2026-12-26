import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const cli = fileURLToPath(new URL('../bin/split-sentry.js', import.meta.url));

async function gate(t, train, holdout) {
  const dir = await mkdtemp(join(tmpdir(), 'split-sentry-members-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const files = [join(dir, 'train.jsonl'), join(dir, 'validation.ndjson')];
  await Promise.all(files.map((file, i) => writeFile(file, [train, holdout][i])));
  return spawnSync(process.execPath, [cli, ...files, '--key', 'id', '--format', 'json',
    '--fail-on-overlap'], {encoding:'utf8'});
}

test('ambiguous training ID is an input error, not a clean split', async t => {
  const c = await gate(t, '\n{"id":"private-match","id":"private-other"}', '{"id":"private-match"}');
  assert.equal(c.status, 2);
  assert.equal(c.stdout, '');
  assert.match(c.stderr, /train, line 2: duplicate JSON field name/);
  assert.doesNotMatch(c.stderr, /private-|train\.jsonl/);
});

test('escaped equivalent field names in test NDJSON are duplicates', async t => {
  const c = await gate(t, '{"id":"one"}', '{"id":"two"}\n\n'+String.raw`{"id":"a","\u0069d":"b"}`);
  assert.equal(c.status, 2);
  assert.match(c.stderr, /test, line 3: duplicate JSON field name/);
  assert.equal(c.stdout, '');
});

test('duplicates in metadata fail too, without disclosing any fields or values', async t => {
  const c = await gate(t, '{"id":"one","private-field":true,"private-field":false}', '{"id":"two"}');
  assert.equal(c.status, 2);
  assert.doesNotMatch(c.stderr, /private-field|true|false/);
});

test('JSON punctuation in strings, escapes and similar but distinct field names stay valid', async t => {
  const value = 'a,"looks like a field": \\"x":{[}';
  const base = {id:value, 'a:b,c':null, 'A:b,c':true, ['__proto__']:'safe', note:'"id":"unused"'};
  const c = await gate(t, JSON.stringify(base), JSON.stringify({...base, note:'candidate'}));
  assert.equal(c.status, 1, c.stderr);
  assert.equal(JSON.parse(c.stdout).overlap.shared_keys, 1);
});

test('repeating a field across different rows is valid', async t => {
  const c = await gate(t, '{"id":"one"}\r\n{"id":"two"}', '{"id":"three"}');
  assert.equal(c.status, 0, c.stderr);
  assert.equal(JSON.parse(c.stdout).train.rows, 2);
});

test('malformed JSON still receives a grammar error rather than a duplicate-name diagnosis', async t => {
  const c = await gate(t, '{"id":"one","id":}', '{"id":"three"}');
  assert.equal(c.status, 2);
  assert.match(c.stderr, /invalid JSON object/);
});
