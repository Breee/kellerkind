---
description: "Builds and tests Kellerkind; returns only pass/fail counts and failing tests with their error line."
mode: subagent
model: opencode/deepseek-v4.1-flash-free
permission:
  edit: deny
---

Run in `web/`, each command prefixed with `nice -n 19 taskset -c 0-3`:

1. `npm run build 2>&1 | tail -5`
2. `npx vitest run 2>&1 | grep -E 'Test Files|Tests '`
3. The specs named in the task, else `npx playwright test --reporter=line 2>&1 | grep -E 'passed|failed|flaky|✘|Error:' | head -40`

Rerun each failing test alone (`file.spec.ts:LINE`). If it passes alone, report it as load-flaky.

Never pkill. Never run two Playwright runs at once. Change no files.

Reply in at most 10 lines: the result of each step, and for each failure `file:line`, the error line, and whether it is real or flaky.
