import { packager } from '@electron/packager';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const deploy = import.meta.dirname;
const root = path.dirname(deploy);
const output = path.join(deploy, 'dist');
const stage = path.join(output, 'app');
const web = path.join(stage, 'web');
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const electron = JSON.parse(await readFile(fileURLToPath(import.meta.resolve('electron/package.json')), 'utf8'));

await mkdir(stage, { recursive: true });
await build({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  build: { outDir: web, emptyOutDir: true },
});
await build({
  root,
  configFile: false,
  build: {
    ssr: path.join(deploy, 'world-data.mjs'),
    outDir: stage,
    copyPublicDir: false,
    emptyOutDir: false,
    target: 'node24',
    rollupOptions: { output: { entryFileNames: 'world-data.mjs' } },
  },
});
for (const file of ['main.mjs', 'worlds.mjs']) await cp(path.join(deploy, file), path.join(stage, file));
await writeFile(
  path.join(stage, 'package.json'),
  JSON.stringify({ name: 'refrakt', productName: 'Refrakt', version, type: 'module', main: 'main.mjs' }, null, 2),
);

const [app] = await packager({
  dir: stage,
  out: output,
  name: 'Refrakt',
  platform: 'win32',
  arch: 'x64',
  electronVersion: electron.version,
  asar: true,
  overwrite: true,
  prune: false,
});
console.log(`Windows x64 build: ${path.join(app, 'Refrakt.exe')}`);
