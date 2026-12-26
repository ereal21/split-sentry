# Contributing to Split Sentry

Use Node.js 20 or later. No runtime or development dependencies are required. Run `node --test` and try the example from the README.

For a bug report, include your Node version, the exact command, **two minimal synthetic files**, expected counts and actual counts/exit code. Do not upload personal identifiers, production data or private labels. For a change, add a regression test covering either the core audit or the public CLI and document any change to report semantics.

Before adding a detector, explain the scientific question, the denominator and when the signal can be misleading. A result should help a human fix a dataset, not pretend to certify a model.
