---
description: Type-check, build all portal targets (gh, poki, cg), commit changes, and push to origin
---

1. Ensure dependencies are installed (run `npm ci` if `node_modules` does not exist).
2. Run TypeScript type checking and the headless core regression suite:
   - `npm run typecheck`
   - `npm run verify:physics`
3. Build all three distribution targets and verify each stays under the 5 MB bundle ceiling:
   - `npm run build:gh`
   - `npm run build:poki`
   - `npm run build:cg`
4. Inspect `git status` and review the diff for any unintended temporary files or broken QA invariants (no external runtime URLs, no direct `localStorage` calls).
5. Stage all intended files (`git add -A`), commit with a concise milestone/checkpoint message, and push to `origin main` (`git push origin main`) so GitHub Pages, local Desktop, and `antigravity.google.com` Remote Agents stay synchronized.
