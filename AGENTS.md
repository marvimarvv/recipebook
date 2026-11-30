<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Verify

Before you report a change as done:

- Run `pnpm lint:check` and `pnpm test`; both must pass. No hook or CI runs them for you.
- A UI change is verified only once you have seen it: open it in the built-in browser (or a Playwright script; the repo has no Playwright dependency) at 390 px wide and at desktop width, and say what you looked at. If you could not look, say so instead of reporting it as done.

# Domain docs

Single-context. The glossary is `GLOSSARY.md` at the repo root; ADRs are `docs/adr/NNNN-slug.md`. Both are tracked and pushed with the work. They replace the `.pocock-skills/GLOSSARY.md` and `.pocock-skills/adr/` paths the skills name; specs and tickets stay in `.pocock-skills/`. Use the glossary's terms in code, copy and specs, and flag a change that contradicts an ADR. Create either file only when there is something to write.

# Accessibility

- Every `hover:` style also applies on `:focus-visible`, so keyboard users get the same feedback.
- Every animation respects `prefers-reduced-motion`: drop movement and scaling, keep only color or opacity changes. Use `useReducedMotion` from framer-motion, or Tailwind's `motion-safe:` / `motion-reduce:` variants and the CSS media query.
