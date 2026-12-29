import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const rootDir = resolve(import.meta.dirname, '..')
const distDir = resolve(rootDir, 'dist')

// T10: Verify ESM import in Node without DOM
const mod = await import(new URL('../dist/flexigrid.js', import.meta.url).href)
if (typeof mod.FlexiGrid !== 'function') {
  throw new Error('ESM dist/flexigrid.js did not export FlexiGrid constructor')
}

// T11: Measure production bundle sizes (raw & gzip)
const jsBuf = readFileSync(resolve(distDir, 'flexigrid.js'))
const iifeBuf = readFileSync(resolve(distDir, 'flexigrid.iife.js'))
const cssBuf = readFileSync(resolve(distDir, 'flexigrid.css'))

const jsGzip = gzipSync(jsBuf).byteLength
const iifeGzip = gzipSync(iifeBuf).byteLength
const cssGzip = gzipSync(cssBuf).byteLength

console.log('Node ESM import (no DOM): OK')
console.log(`dist/flexigrid.js:      ${(jsBuf.byteLength / 1024).toFixed(2)} KiB raw | ${(jsGzip / 1024).toFixed(2)} KiB gzip (target <= 60 KiB)`)
console.log(`dist/flexigrid.iife.js: ${(iifeBuf.byteLength / 1024).toFixed(2)} KiB raw | ${(iifeGzip / 1024).toFixed(2)} KiB gzip`)
console.log(`dist/flexigrid.css:     ${(cssBuf.byteLength / 1024).toFixed(2)} KiB raw | ${(cssGzip / 1024).toFixed(2)} KiB gzip (target <= 10 KiB)`)

if (jsGzip > 60 * 1024) {
  throw new Error(`ESM gzip size exceeded 60 KiB: ${jsGzip} bytes`)
}
if (cssGzip > 10 * 1024) {
  throw new Error(`CSS gzip size exceeded 10 KiB: ${cssGzip} bytes`)
}
