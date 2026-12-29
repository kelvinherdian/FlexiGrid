import { execFileSync } from 'node:child_process'
import { rmSync, existsSync, renameSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'

const rootDir = resolve(import.meta.dirname, '..')
const distDir = resolve(rootDir, 'dist')

// Clean only this package's dist directory
rmSync(distDir, { recursive: true, force: true })

// 1. Build ESM bundle + CSS
await build({
  configFile: false,
  root: rootDir,
  build: {
    outDir: distDir,
    emptyOutDir: false,
    sourcemap: false,
    minify: 'esbuild',
    cssCodeSplit: false,
    lib: {
      entry: resolve(rootDir, 'src/index.ts'),
      formats: ['es'],
      fileName: () => 'flexigrid.js',
      cssFileName: 'flexigrid',
    },
  },
})

// 2. Build IIFE bundle exposing window.FlexiGrid as constructor
await build({
  configFile: false,
  root: rootDir,
  build: {
    outDir: distDir,
    emptyOutDir: false,
    sourcemap: false,
    minify: 'esbuild',
    lib: {
      entry: resolve(rootDir, 'src/iife.ts'),
      name: 'FlexiGrid',
      formats: ['iife'],
      fileName: () => 'flexigrid.iife.js',
    },
    rollupOptions: {
      output: {
        exports: 'default',
      },
    },
  },
})

// Normalize CSS output filename if Vite named it style.css
const styleCss = resolve(distDir, 'style.css')
const flexiCss = resolve(distDir, 'flexigrid.css')
if (existsSync(styleCss) && !existsSync(flexiCss)) {
  renameSync(styleCss, flexiCss)
}

// 3. Emit TypeScript declarations
const tscBin = resolve(rootDir, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc')
execFileSync(tscBin, ['-p', 'tsconfig.build.json'], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
})

// Clean any non-public declaration subdirectories if emitted
for (const entry of readdirSync(distDir, { withFileTypes: true })) {
  if (entry.isDirectory()) {
    rmSync(resolve(distDir, entry.name), { recursive: true, force: true })
  }
}

console.log('Build complete:', readdirSync(distDir).join(', '))
