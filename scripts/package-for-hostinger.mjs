#!/usr/bin/env node
// Builds a per-service SOURCE-ONLY deploy folder for Hostinger's shared-hosting "Web App"
// (Node.js) feature.
//
// Earlier version of this script pre-built dist/+node_modules locally and zipped that up —
// turns out Hostinger's own deploy pipeline *always* deletes any uploaded node_modules and then
// runs its own `npm install` + `npm run build` from source, regardless of what's in the archive
// (confirmed by an actual failed deploy: build log showed "Removing node_modules from the
// uploaded source" followed immediately by failure, because npm install could not resolve the
// `shared` workspace dependency from the public registry). So the only things that matter for
// Hostinger are: package.json, package-lock.json (pinned so a fresh install matches what we test
// locally), tsconfig.json, and src/ — no local build step needed or wanted.
//
// core-service depends on the `shared` workspace (resolved locally via an npm-workspaces
// symlink), which doesn't exist outside this monorepo and isn't published to npm — so for this
// one service, `shared`'s single source file is vendored directly into its own src/ tree and its
// `from 'shared'` imports are rewritten to the vendored relative path. (notification-service
// lists `shared` as a dependency too but no file in it actually imports from 'shared' — so it's
// simply dropped for that service, nothing to vendor.)
//
// Usage:
//   node scripts/package-for-hostinger.mjs            # all four services
//   node scripts/package-for-hostinger.mjs core-service media-service

import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const outRoot = path.join(repoRoot, 'dist-hostinger');

// vendorsShared: core-service actually imports from 'shared' in its source and needs the real
// file vendored in. notification-service lists `shared` in package.json but never imports it.
const SERVICES = {
  'api-gateway': { vendorsShared: false },
  'core-service': { vendorsShared: true },
  'notification-service': { vendorsShared: false },
  'media-service': { vendorsShared: false },
};

function run(cmd, args, cwd) {
  console.log(`$ ${cmd} ${args.join(' ')}  (in ${path.relative(repoRoot, cwd) || '.'})`);
  // shell:true is needed on Windows for npm's .cmd shim to resolve correctly via execFileSync.
  // Safe here — every arg is a fixed, hardcoded string, never user input or filesystem data.
  execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
}

function copySource(srcDir, destDir) {
  cpSync(srcDir, destDir, {
    recursive: true,
    filter: (src) => !src.includes(`${path.sep}node_modules`) && !src.includes(`${path.sep}dist`),
  });
}

function packageService(name) {
  const { vendorsShared } = SERVICES[name];
  console.log(`\n=== Packaging ${name} (vendorsShared=${vendorsShared}) ===`);

  const outDir = path.join(outRoot, name);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  // 1. package.json — drop the unresolvable `shared` dependency (it's either vendored as a
  // source file below, or — for notification-service — not actually used at all).
  const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'services', name, 'package.json'), 'utf8'));
  delete pkg.dependencies?.shared;
  writeFileSync(path.join(outDir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');

  // 2. tsconfig.json, unmodified.
  cpSync(path.join(repoRoot, 'services', name, 'tsconfig.json'), path.join(outDir, 'tsconfig.json'));

  // 3. src/, unmodified except the `shared` import rewrite below.
  copySource(path.join(repoRoot, 'services', name, 'src'), path.join(outDir, 'src'));

  // 4. Vendor `shared` as a plain source file and rewrite the handful of `from 'shared'`
  // imports to point at it — every importing file lives one level under src/ (src/models/*.ts,
  // src/auth/*.ts, src/services/*.ts), so the relative path is uniformly '../shared.js'.
  if (vendorsShared) {
    cpSync(path.join(repoRoot, 'shared', 'enums.ts'), path.join(outDir, 'src', 'shared.ts'));
    for (const file of walk(path.join(outDir, 'src'))) {
      if (!file.endsWith('.ts')) continue;
      const content = readFileSync(file, 'utf8');
      const rewritten = content.replace(/from 'shared';/g, "from '../shared.js';");
      if (rewritten !== content) writeFileSync(file, rewritten);
    }
  }

  // 5. Pin dependency versions: Hostinger runs a fresh `npm install` from whatever we upload.
  // Seed with the *repo's own* package-lock.json (not a from-scratch resolution — tried that
  // first, and it silently re-resolved @apollo/subgraph to a newer major with a breaking type
  // change, since nothing pinned it to the version the rest of this repo actually builds
  // against) so npm reuses the already-known-good versions for everything this package.json
  // references, then rewrites it down to a lockfile scoped to just this one package.
  cpSync(path.join(repoRoot, 'package-lock.json'), path.join(outDir, 'package-lock.json'));
  run('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund'], outDir);

  console.log(`-> ${path.relative(repoRoot, outDir)} ready (zip its contents and upload to Hostinger)`);
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      yield* walk(full);
    } else {
      yield full;
    }
  }
}

const requested = process.argv.slice(2);
const targets = requested.length > 0 ? requested : Object.keys(SERVICES);
for (const name of targets) {
  if (!SERVICES[name]) {
    console.error(`Unknown service "${name}". Expected one of: ${Object.keys(SERVICES).join(', ')}`);
    process.exit(1);
  }
}
for (const name of targets) {
  packageService(name);
}
console.log(`\nAll done. Zip each folder's CONTENTS (not the folder itself) under ${path.relative(repoRoot, outRoot)}/ and upload as its own Hostinger Node.js Web App.`);
