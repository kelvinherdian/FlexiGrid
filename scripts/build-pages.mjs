import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'

const rootDir = resolve(import.meta.dirname, '..')
const siteDir = resolve(rootDir, '_site')

rmSync(siteDir, { recursive: true, force: true })
mkdirSync(resolve(siteDir, 'examples'), { recursive: true })

// Copy index, dist bundles, and static HTML demos
cpSync(resolve(rootDir, 'index.html'), resolve(siteDir, 'index.html'))
cpSync(resolve(rootDir, 'dist'), resolve(siteDir, 'dist'), { recursive: true })

for (const file of ['local.html', 'iife.html', 'api.html', 'v02.html', 'v03.html', 'v04.html']) {
  cpSync(resolve(rootDir, 'examples', file), resolve(siteDir, 'examples', file))
}

// Transpile examples/mock-api.ts to browser-ready ESM for static hosting (GitHub Pages)
await build({
  configFile: false,
  root: rootDir,
  build: {
    outDir: resolve(siteDir, 'examples'),
    emptyOutDir: false,
    minify: 'esbuild',
    lib: {
      entry: resolve(rootDir, 'examples/mock-api.ts'),
      formats: ['es'],
      fileName: () => 'mock-api.js',
    },
  },
})

// Point _site/examples/api.html to the transpiled mock-api.js
const apiHtmlPath = resolve(siteDir, 'examples', 'api.html')
const apiHtml = readFileSync(apiHtmlPath, 'utf8').replace('./mock-api.ts', './mock-api.js')
writeFileSync(apiHtmlPath, apiHtml, 'utf8')

console.log('Static GitHub Pages site built in _site/')
