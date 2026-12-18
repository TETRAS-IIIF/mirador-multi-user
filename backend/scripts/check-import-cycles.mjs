// Fails when source files import each other in a circle (A -> B -> A).
// Such files can't be loaded or tested apart, and NestJS needs forwardRef()
// to start. Break the circle by moving the shared part to its own module.
//
// Entities are left out: TypeORM relations go both ways by design.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

const root = resolve(process.argv[2] ?? 'src');
const ignored = /(\.entity|spec)\.ts$/;

const files = readdirSync(root, { recursive: true })
  .map((file) => join(root, file))
  .filter((file) => file.endsWith('.ts') && !ignored.test(file));
const known = new Set(files);

const importsOf = (file) => {
  const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'));
  return importedFiles
    .map(({ fileName }) => fileName)
    .filter((name) => name.startsWith('.') || name.startsWith('src/'))
    .map((name) =>
      name.startsWith('.')
        ? resolve(dirname(file), name)
        : join(root, name.slice('src/'.length)),
    )
    .map((path) =>
      [path, `${path}.ts`, join(path, 'index.ts')].find(
        (candidate) => known.has(candidate) && existsSync(candidate),
      ),
    )
    .filter(Boolean);
};
const graph = new Map(files.map((file) => [file, importsOf(file)]));

// Depth-first walk: meeting a file that is still on the path closes a circle.
const done = new Set();
const cycles = [];
const visit = (file, path) => {
  const start = path.indexOf(file);
  if (start !== -1) {
    cycles.push([...path.slice(start), file]);
    return;
  }
  if (done.has(file)) return;
  for (const next of graph.get(file)) visit(next, [...path, file]);
  done.add(file);
};
for (const file of files) visit(file, []);

if (cycles.length > 0) {
  console.error(`${cycles.length} import cycle(s) found:`);
  for (const cycle of cycles) {
    console.error(
      `\n  ${cycle.map((file) => relative(root, file)).join('\n    -> ')}`,
    );
  }
  process.exit(1);
}
console.log(`No import cycle in ${files.length} files.`);
