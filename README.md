# Split Sentry

Find the records that slipped across your train/test boundary, **before** you trust a model score.

Split Sentry is a small, offline command-line auditor for tabular ML datasets. Choose the column that should identify an independent example (a speaker, an item, a recording, or a combination of fields). It checks where those keys recur across splits and points to matching record numbers so you can investigate locally. No Python environment, third-party packages, accounts or uploaded data.

## Try it in a minute

Install **Node.js 20 or newer**, download the [release source](https://github.com/ereal21/split-sentry/releases), and extract it, or clone the project:

```sh
git clone https://github.com/ereal21/split-sentry.git
cd split-sentry
node bin/split-sentry.js examples/train.csv examples/test.jsonl --key sample --label label
```

The deliberately flawed fruit dataset includes **one shared ID**. Its first occurrence is training record **3** and test record **1** (headers and blank lines excluded). The same training ID appears twice. One training color is missing, and the same ID has different labels across the two files.

```text
Overlap: 1 shared keys; 1/3 keyed test rows (33.3%)
  first record pairs (train:test): 3:1
Labels: 1 shared keys with mixed labels; distribution distance (TV): 0.4667
```

**What to do with this result:** If these are repeat observations of the same fruit, split by the fruit ID, not by CSV row, and audit again. Investigate conflicting labels rather than automatically dropping either record. The tool never rewrites data.

### Optional: install the standalone CLI

Download `split-sentry-0.2.0.tgz` from the [v0.2.0 release](https://github.com/ereal21/split-sentry/releases/tag/v0.2.0) and run in its directory:

```sh
npm install --global ./split-sentry-0.2.0.tgz
split-sentry --help
```

Global npm installation is optional. Running directly from source has the same behavior and needs no install step. It is not published to the npm registry.

## Common uses

**Cross-format audit:** CSV, tab-separated TSV and one-object-per-line JSONL/NDJSON can be mixed. Inputs are selected by extension; CSV uses a comma, TSV a tab.

```sh
node bin/split-sentry.js train.tsv holdout.ndjson --key recording_id
```

**Composite entity:** repeat `--key` for dataset-local IDs that only become unique together. A simple string concatenation can collide; Split Sentry compares ordered tuples.

```sh
node bin/split-sentry.js train.csv test.csv --key collection --key item_id
```

**CI gate:** the command normally reports findings without failing. Add `--fail-on-overlap` for exit **1** only if a shared non-missing key exists. Invalid input or usage always exits **2**; a successful ungated audit or clean gated run exits **0**.

```sh
node bin/split-sentry.js train.csv test.csv --key subject --format json --fail-on-overlap > audit.json
```

**Machine-readable report:** `--format json` returns the complete versioned schema. `--examples 0` omits record locations; `--examples N` permits up to 50. Add `--label class` for class-distribution comparisons. Only if you also specify `--show-labels` will the JSON report include label values and counts.

## What the numbers mean

| Field | Interpretation |
|---|---|
| `repeated_key_rows` | All keyed rows after the first occurrence of that key **within** a split, even if other fields differ. |
| `missing_key_rows` | Rows missing any part of the selected key. Reported separately and excluded from overlap. |
| `matching_test_rows` | Counts **all** test rows whose key exists in training, not just distinct keys. |
| `rate_of_keyed_test_rows` | Matching test rows / test rows with complete keys. Undefined denominators produce `null`, not zero. |
| `missing_by_column` / `schema` | Counts missing fields over the union of columns, and lists columns present in only one split. Header-only CSV/TSV preserves its schema. |
| `mixed_label_shared_keys` | Overlapping keys with at least one known label on each side and more than one distinct label across both sides. |
| `total_variation_distance` | Half the sum of absolute differences in class proportions (0 = identical; 1 = disjoint). Uses only labelled rows; `null` if either split has none. Different distributions are not proof of leakage. |

## Matching, privacy and limitations

- Choose a key according to your intended evaluation. If you're testing on previously unseen speakers, use speaker ID. A common color or label alone is usually a poor key. Keys must be distinct from the label.
- Values are case-sensitive; surrounding spaces are preserved, not silently trimmed. Null, absent and whitespace-only cells are missing. Literal `NA` is ordinary text. No automatic fuzzy matching or identity inference.
- Read UTF-8 files. Quoted CSV/TSV fields may contain delimiters, newlines and doubled quotes. Physical CRLF/CR line boundaries are normalized to LF inside multiline fields. Blank physical lines outside records are ignored.
- JSONL must contain flat objects with scalar values. Numeric and boolean values are converted to text so JSON integer `1` matches CSV `1`, but not CSV `001`. Use strings for IDs, long numbers and exact decimals. Each decoded field name must appear only once per object: for example, `{"id":"A","id":"B"}` is ambiguous and exits **2** instead of silently auditing only B. Escaped-equivalent names count as duplicates. Fix such rows at the source, rather than assuming either value is correct. Empty JSONL cannot supply the required schema.
- Data stays on the machine. Reports include column names, aggregate counts and optionally record positions; raw keys and complete rows are never printed. Label values appear only with `--show-labels`. Review report metadata before sharing.
- Inputs are streamed. Distinct keys, their first positions, observed labels and column counts remain **in memory**. High-cardinality data can exceed available RAM. This version does not detect near-duplicates, time-series lookahead or features derived from targets. Absence of exact overlap does not prove a leak-free split.

## Develop

```sh
node --test
node bin/split-sentry.js --help
```

The core in `src/audit.js` is independent of formatting and can also be imported directly:

```js
import { audit } from './src/audit.js';
const report = await audit('train.csv', 'test.csv', { key: ['subject_id'] });
console.log(report.overlap.shared_keys);
```

See [contributing](CONTRIBUTING.md) to report a parser edge case **without sharing private data** and [the changelog](CHANGELOG.md) for what shipped. MIT licensed.
