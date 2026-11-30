# Security policy

## Reporting a vulnerability

Please report vulnerabilities by email to **hello@pineappleroyale.com**, with "Security"
in the subject. Do not disclose them publicly until they are fixed.

Useful reports include:

- a flaw in the specification ([`SPEC.md`](SPEC.md)) that would let a deal be chosen,
  altered or predicted, or let a proof pass checks it should fail;
- a difference between the reference implementation and the specification, or a test
  vector that an independent implementation disagrees with;
- a way to make a verifier show a result that does not follow from the checks.

Please include the steps or the proof file needed to reproduce the issue. We will
acknowledge your report and keep you informed of the fix.

## Scope

This repository covers the `pineapple-deck-v1` specification, the reference
implementation, the test vectors and, once published, the web verifier built from it.
