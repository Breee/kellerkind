# Kellerkind — Agent Rules

Offline-first storage and pantry tracker: boxes with QR codes, scan to see the content.

| Path | What |
|---|---|
| `docs/spec/` | Specification: architecture and every feature. Source of truth for behaviour. |
| `docs/adr/` | Decisions (MADR), one file per decision: `NNNN-<slug>.md` |
| `ai-docs/` | Planning and tracking: `phases.md`, `caveats.md`, `upstream/` |
| `pocs/NN-name/` | Proofs of concept (run script, README with result) |
| `.opencode/skills/project-management/` | Issue types, project fields, GOOD/DONE/PROOF/REVIEW workflow |

## HARD RULE: spec first

Behaviour is defined in `docs/spec/` before it is built. A change of behaviour changes the spec in the same commit series. A decision between options gets an ADR in `docs/adr/`.

## HARD RULE: never hack around limitations

If you hit a limitation that may be a bug or a design flaw in a browser, a library, a tool, or anything else:

1. Stop. Do not work around it (no disabled checks, no retries that hide the error, no copied and patched library code).
2. Write it down: `ai-docs/caveats.md` entry (C-number) with the exact symptom and versions.
3. Look upstream, in this order, and write the result into the caveat:
   1. Is there a newer version that fixes it? Read its release notes and try it in a PoC.
   2. Else: is there an open issue or pull request that fixes it? Link it.
   3. Else: write a submittable bug report: `ai-docs/upstream/<project>-<slug>.md` (upstream issue template, repro, expected vs actual, versions).
4. Tell the user and let them decide. A documented, intended config option may only be used if the user approves it as a decision (new ADR in `docs/adr/`).

## HARD RULE: research and PoC before building

1. Research first: read the docs of the library or tool before you build on it or say what it can or cannot do. Sources go into the issue.
2. PoC second: show it works in `pocs/NN-name/` before it goes into the app. This applies above all to offline storage, sync and QR scanning.
3. Only then build it into Kellerkind, from what the PoC showed.

## HARD RULE: project management

GitHub issues + GitHub Project **kellerkind** (https://github.com/users/Breee/projects/4) are the source of truth and must be up to date at all times. Milestones are not used. Load skill `project-management` before creating, starting, or closing work.

1. Every work item has an issue before work starts: one `type:` label (feature, enhancement, bug, security, caveat, upstream; templates in `.github/ISSUE_TEMPLATE/`), added to the project with Phase (+ Severity for bug/security/caveat). No untracked work.
2. Every issue states **GOOD** (the target behaviour/quality bar) and **DONE** (checkable exit criteria) in its body.
3. Commits reference the issue: `<what> (#N)`. Push to `origin main` after every closed issue.
4. Closing requires **PROOF**: a comment with commit(s) and the exact commands run + decisive output that show each DONE criterion met.
5. Closing requires **REVIEW**: a subagent reviews the change/result against GOOD/DONE before closing; findings and their resolution go into the closing comment.
6. Status changes (blocked, postponed, moved, not planned) are reflected immediately: project Status/Phase/Sprint, `status:blocked` label, comment with reason.
