# Changelog

## 0.2.0

JSONL and NDJSON rows with repeated field names are now rejected (exit 2) rather than silently using the last value. Version 0.1.0 could report a clean split if a repeated entity ID was overwritten. Names are compared after JSON escape decoding. Diagnostics identify the split and physical line without printing the field name or contents. If an exporter emits duplicates, fix the exporter or resolve the conflicting values before auditing. No changes to the report schema or to well-formed CSV, TSV or flat JSON objects with unique field names.

## 0.1.0

Initial public release. Audits flat CSV/TSV/JSONL/NDJSON splits using exact single or composite keys, reports within-split repeats and cross-split matches with record locations, compares missingness and optional label distributions, and provides JSON output and an opt-in CI gate. No external runtime dependencies.
