#!/usr/bin/env node
// 校验 registry.json（社区区，手工登记）
// 用法：node scripts/validate-registry.mjs

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FILE = path.join(ROOT, 'registry.json')

let data
try {
  data = JSON.parse(await readFile(FILE, 'utf8'))
} catch (err) {
  console.error(`✗ 读 registry.json 失败: ${err.message}`)
  process.exit(1)
}

const errors = []
if (data.schemaVersion !== 1) errors.push('schemaVersion 必须为 1')
if (!Array.isArray(data.plugins)) errors.push('plugins 必须是数组')

const ids = new Set()
for (const [i, p] of (data.plugins ?? []).entries()) {
  const at = `plugins[${i}]（${p?.id ?? '无 id'}）`
  if (!p || typeof p !== 'object') {
    errors.push(`${at}: 不是对象`)
    continue
  }
  if (typeof p.id !== 'string' || !p.id.startsWith('biliworkshop.')) {
    errors.push(`${at}: id 必须以 biliworkshop. 开头`)
  } else if (ids.has(p.id)) {
    errors.push(`${at}: id 重复`)
  }
  if (typeof p.id === 'string') ids.add(p.id)

  for (const key of ['name', 'version', 'npmPackage', 'repository', 'apiVersion']) {
    if (typeof p[key] !== 'string' || !p[key].trim()) errors.push(`${at}: 缺少 ${key}`)
    else if (p[key].includes('<TODO')) errors.push(`${at}: ${key} 还是占位符`)
  }
  if (typeof p.description === 'string' && p.description.includes('<TODO')) {
    errors.push(`${at}: description 还是占位符`)
  }
  if (typeof p.sha256 !== 'string' || p.sha256.includes('<TODO')) {
    errors.push(`${at}: sha256 没填（npm tarball 的 sha256）`)
  }
  if (!Array.isArray(p.permissions)) errors.push(`${at}: permissions 必须是数组`)
}

if (errors.length) {
  console.error(`✗ registry.json 校验失败（${errors.length} 条）:`)
  for (const e of errors) console.error('  - ' + e)
  process.exit(1)
}
console.log(`✓ registry.json 校验通过，共 ${data.plugins.length} 个社区插件`)
