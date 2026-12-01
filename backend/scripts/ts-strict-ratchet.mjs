#!/usr/bin/env node
// Strict TypeScript ratchet.
//
// Type-checks the whole backend with the strict options on, and:
// - fails if a file listed in tsconfig.strict.json ("files"), or a file it
//   imports, has strict errors (the allowlist must only grow cleaner);
// - prints the remaining strict errors overall, so progress is visible;
// - lists the files that are clean and could join the allowlist.
//
// Usage:
//   node scripts/ts-strict-ratchet.mjs           check (CI)
//   node scripts/ts-strict-ratchet.mjs --update  add every clean file to the allowlist
//   node scripts/ts-strict-ratchet.mjs --verbose also print the errors per file
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const strictConfigPath = path.join(root, 'tsconfig.strict.json');
const update = process.argv.includes('--update');
const verbose = process.argv.includes('--verbose');

const rel = (file) => path.relative(root, file).split(path.sep).join('/');

function readConfig(configPath) {
  const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile);
  if (error)
    throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
  return config;
}

// The strict options come from tsconfig.strict.json; the file set is the whole
// project as tsconfig.json sees it.
const strictRaw = readConfig(strictConfigPath);
const allowlist = strictRaw.files ?? [];
const baseRaw = readConfig(path.join(root, 'tsconfig.json'));
const parsed = ts.parseJsonConfigFileContent(
  {
    ...baseRaw,
    compilerOptions: {
      ...baseRaw.compilerOptions,
      ...strictRaw.compilerOptions,
    },
  },
  ts.sys,
  root,
);
const options = { ...parsed.options, noEmit: true, incremental: false };
const host = ts.createCompilerHost(options);
const program = ts.createProgram(parsed.fileNames, options, host);

const projectFiles = program
  .getSourceFiles()
  .filter(
    (sf) => !sf.isDeclarationFile && !sf.fileName.includes('/node_modules/'),
  );

// Errors per project file.
const errors = new Map();
for (const sf of projectFiles) {
  const diags = [
    ...program.getSyntacticDiagnostics(sf),
    ...program.getSemanticDiagnostics(sf),
  ].filter((d) => d.category === ts.DiagnosticCategory.Error);
  errors.set(rel(sf.fileName), diags);
}
const globalErrors = [
  ...program.getOptionsDiagnostics(),
  ...program.getGlobalDiagnostics(),
];

// Local imports of each project file, to check whole import closures.
const imports = new Map();
for (const sf of projectFiles) {
  const deps = [];
  for (const ref of ts.preProcessFile(sf.text, true, true).importedFiles) {
    const resolved = ts.resolveModuleName(
      ref.fileName,
      sf.fileName,
      options,
      host,
    ).resolvedModule;
    if (
      resolved &&
      !resolved.isExternalLibraryImport &&
      errors.has(rel(resolved.resolvedFileName))
    ) {
      deps.push(rel(resolved.resolvedFileName));
    }
  }
  imports.set(rel(sf.fileName), deps);
}

// Files whose own errors or whose imports' errors keep them out of the allowlist.
function dirtyInClosure(file) {
  const seen = new Set();
  const stack = [file];
  const dirty = [];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    if (errors.get(f)?.length) dirty.push(f);
    stack.push(...(imports.get(f) ?? []));
  }
  return dirty;
}

const allFiles = [...errors.keys()].sort();
const total =
  [...errors.values()].reduce((n, d) => n + d.length, 0) + globalErrors.length;
const filesWithErrors = allFiles.filter((f) => errors.get(f).length);
const ready = allFiles.filter(
  (f) => !allowlist.includes(f) && dirtyInClosure(f).length === 0,
);

const missing = allowlist.filter((f) => !errors.has(f));
const regressions = allowlist
  .map((f) => [f, dirtyInClosure(f)])
  .filter(([, dirty]) => dirty.length);

if (verbose) {
  for (const f of filesWithErrors) {
    for (const d of errors.get(f)) {
      const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
      console.log(
        `${f}:${line + 1}:${character + 1} TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`,
      );
    }
  }
}

if (update && ready.length) {
  strictRaw.files = [...allowlist, ...ready].sort();
  fs.writeFileSync(strictConfigPath, JSON.stringify(strictRaw, null, 2) + '\n');
  console.log(`Added ${ready.length} file(s) to tsconfig.strict.json.`);
}

const listed = update ? allowlist.length + ready.length : allowlist.length;
console.log(
  `Strict TypeScript: ${total} error(s) left in ${filesWithErrors.length} of ${allFiles.length} files.`,
);
console.log(
  `Allowlist (tsconfig.strict.json): ${listed} of ${allFiles.length} files.`,
);
if (!update && ready.length) {
  console.log(
    `${ready.length} clean file(s) not in the allowlist yet (run with --update to add them):`,
  );
  for (const f of ready) console.log(`  ${f}`);
}

let failed = false;
for (const f of missing) {
  console.error(
    `ERROR: ${f} is in tsconfig.strict.json but not in the project (renamed or deleted?).`,
  );
  failed = true;
}
for (const [f, dirty] of regressions) {
  console.error(
    `ERROR: ${f} is in the strict allowlist but has strict errors in: ${dirty.join(', ')}`,
  );
  failed = true;
}
if (globalErrors.length) {
  console.error(ts.formatDiagnostics(globalErrors, host));
  failed = true;
}
if (failed) {
  console.error(
    'Fix the errors (run with --verbose to see them), or run `npm run typecheck:strict`.',
  );
  process.exit(1);
}
