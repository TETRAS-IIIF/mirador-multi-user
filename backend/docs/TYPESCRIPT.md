# Strict TypeScript in the backend

The backend compiles with a loose `tsconfig.json` (`strictNullChecks: false`,
`noImplicitAny: false`, `strictBindCallApply: false`). Switching it to `strict`
in one go would touch most source files at once, so we tighten it file by file.

## How it works

- `tsconfig.strict.json` extends `tsconfig.json` with `strict: true` (and the
  options the base config turns off). Its `files` list is the **allowlist**: the
  files that already compile cleanly in strict mode, together with every local
  file they import.
- `npm run typecheck:strict` runs `tsc` on the allowlist only. It must pass.
- `npm run typecheck:ratchet` type-checks the **whole** backend in strict mode
  and:
  - fails if a listed file, or a file it imports, has strict errors;
  - fails if a listed file no longer exists (update the list when renaming);
  - prints how many strict errors are left overall, and the clean files that
    are not listed yet.
  CI runs it in the `Backend tests` workflow, after lint.
- Options: `--verbose` prints every remaining error with its location,
  `--update` adds every clean file to the allowlist.
- ESLint reports `@typescript-eslint/no-explicit-any` as a **warning**, so a new
  `any` shows up in the editor and in `npm run lint:check` without failing it.

## The plan

1. When you touch a file, fix its strict errors if it is reasonable to do so
   (`npm run typecheck:ratchet -- --verbose` shows them), then run
   `npm run typecheck:ratchet -- --update` and commit the new allowlist. Keep
   such fixes in the same PR as the change, or in a small dedicated PR: avoid
   mass edits that conflict with other open PRs.
2. Prefer real types over `any`, and handling `null`/`undefined` over the `!`
   non-null assertion. On TypeORM entities and DTOs, the definite assignment
   `!` (`id!: number;`) is the usual fix for `TS2564`.
3. Once the allowlist covers every file (the ratchet prints `0 error(s) left`),
   move the strict options into `tsconfig.json`, drop the allowlist and the
   ratchet, and set `no-explicit-any` to `error`.

## Status

Measured when the ratchet was added (TypeScript 5.9):

- 969 strict errors left, in 124 of 255 files.
- 53 files in the allowlist.
- 383 `no-explicit-any` warnings.

Main error kinds: `TS18046` (`unknown` value used, mostly `catch (error)`),
`TS2564` (entity/DTO property not initialised in the constructor),
`TS7006` (parameter with an implicit `any`), `TS2345` (possibly `null` or
`undefined` argument).
