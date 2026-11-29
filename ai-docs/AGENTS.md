# ai-docs — Agent Rules

Planning for Kellerkind. Spec: `../docs/spec/`. Decisions: `../docs/adr/`. Project rules: `../AGENTS.md`.

## Layout

```
ai-docs/
├── AGENTS.md
├── phases.md
├── caveats.md
└── upstream/
```

Sprints, when they start, live in `ai-docs/sprints/NN-slug/` with one `FNN-slug/` per feature (plan + review commands), same as zero.

## Rules

- Keep it short. Bullets over prose.
- New decision → `../docs/adr/NNNN-slug.md`. New gap → `caveats.md` C-number.
- Load skill `project-management` before issue create/start/close.
