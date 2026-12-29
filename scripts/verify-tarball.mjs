import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const rootDir = resolve(import.meta.dirname, '..')
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const tempDir = mkdtempSync(join(tmpdir(), 'flexigrid-consumer-'))
let tarballPath = ''

try {
  // 1. Pack local tarball
  const packOut = execFileSync(npmBin, ['pack', '--pack-destination', tempDir], {
    cwd: rootDir,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  }).trim()
  const tgzName = packOut.split(/\r?\n/).pop()?.trim()
  if (!tgzName) throw new Error('Failed to determine packed tarball name')
  tarballPath = join(tempDir, tgzName)

  // 2. Initialize clean consumer project
  writeFileSync(
    join(tempDir, 'package.json'),
    JSON.stringify({ name: 'flexigrid-consumer-test', private: true, type: 'module' }, null, 2),
  )
  execFileSync(npmBin, ['install', '--no-audit', '--no-fund', tarballPath], {
    cwd: tempDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })

  // 3. Verify ESM import without DOM
  writeFileSync(
    join(tempDir, 'check-esm.mjs'),
    `import { FlexiGrid } from 'flexigrid'\nif (typeof FlexiGrid !== 'function') throw new Error('Expected FlexiGrid constructor')\nconsole.log('Consumer ESM import (no DOM): OK')\n`,
  )
  execFileSync(process.execPath, [join(tempDir, 'check-esm.mjs')], {
    cwd: tempDir,
    stdio: 'inherit',
  })

  // 4. Verify CSS and IIFE files exist in installed package
  const pkgDir = join(tempDir, 'node_modules', 'flexigrid')
  for (const rel of ['dist/flexigrid.js', 'dist/flexigrid.iife.js', 'dist/flexigrid.css', 'dist/index.d.ts']) {
    if (!existsSync(join(pkgDir, rel))) {
      throw new Error(`Missing expected package file: ${rel}`)
    }
  }

  // 5. Verify TypeScript types in consumer using repo's tsc
  writeFileSync(
    join(tempDir, 'check-types.ts'),
    `import { FlexiGrid, type Options } from 'flexigrid'\nconst opts: Options = { label: 'Produk', columns: [{ field: 'id', title: 'Kode', type: 'text' }], data: [{ id: 'P-01' }] }\nexport const ctor: typeof FlexiGrid = FlexiGrid\nexport const sample = opts\n`,
  )
  const tscBin = resolve(rootDir, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc')
  execFileSync(tscBin, ['--noEmit', '--strict', '--moduleResolution', 'bundler', '--module', 'esnext', '--target', 'es2022', join(tempDir, 'check-types.ts')], {
    cwd: tempDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })

  console.log('Tarball consumer verification (T10 & RELEASE.md #5): ALL PASSED')
} finally {
  rmSync(tempDir, { recursive: true, force: true })
}
