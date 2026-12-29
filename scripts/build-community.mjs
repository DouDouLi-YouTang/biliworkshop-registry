#!/usr/bin/env node
// 生成「未审核区」索引 community.json
//
// 流程：
//   1. GitHub Search API 抓 topic:biliworkshop-plugin 的公开仓库
//   2. 逐条核对 4 条收录门槛
//   3. 下载 npm tarball 现算 sha256
//   4. 写 community.json
//
// 用法：GITHUB_TOKEN=xxx node scripts/build-community.mjs
// （GitHub Actions 里直接传 secrets.GITHUB_TOKEN）

import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TOPIC = 'biliworkshop-plugin'
const TOKEN = process.env.GITHUB_TOKEN ?? ''
const UA = 'biliworkshop-registry-builder'
const MAX_SEARCH_PAGES = 10

const GH_HEADERS = {
  accept: 'application/vnd.github+json',
  'user-agent': UA,
  ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}),
}

const log = (...a) => console.log(...a)

function normalizeRepo(raw) {
  if (!raw) return ''
  let s = typeof raw === 'string' ? raw : raw.url ?? ''
  s = String(s).trim().toLowerCase()
  if (!s) return ''
  if (s.startsWith('github:')) s = `https://github.com/${s.slice('github:'.length)}`
  else if (/^[\w.-]+\/[\w.-]+$/.test(s)) s = `https://github.com/${s}`
  s = s.replace(/^git\+/, '').replace(/^git:\/\//, 'https://')
  s = s.replace(/^ssh:\/\/git@github\.com\//, 'https://github.com/')
  s = s.replace(/^git@github\.com:/, 'https://github.com/')
  s = s.replace(/\.git$/, '').replace(/\/+$/, '')
  return s
}

async function ghJson(url) {
  const res = await fetch(url, { headers: GH_HEADERS })
  if (!res.ok) throw new Error(`GitHub API ${res.status} ${url}`)
  return res.json()
}

async function ghOk(url) {
  const res = await fetch(url, { headers: GH_HEADERS })
  if (res.ok) await res.body?.cancel()
  return res.ok
}

async function rawText(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA } })
  if (!res.ok) return null
  return res.text()
}

async function searchRepos() {
  const all = []
  for (let page = 1; page <= MAX_SEARCH_PAGES; page++) {
    const url =
      `https://api.github.com/search/repositories?q=topic:${TOPIC}` +
      `&per_page=100&page=${page}&sort=updated&order=desc`
    const data = await ghJson(url)
    const items = data.items ?? []
    all.push(...items)
    if (items.length < 100 || all.length >= (data.total_count ?? 0)) break
  }
  return all
}

// BiliWorkshop 插件的入口字段是 manifest.entry（兼容 main / entryPoint）。
function pickEntry(manifest) {
  return manifest?.entry ?? manifest?.main ?? manifest?.entryPoint ?? null
}

async function checkRepo(repo) {
  const [owner, name] = repo.full_name.split('/')
  const branch = repo.default_branch || 'main'
  const rawBase = `https://raw.githubusercontent.com/${owner}/${name}/${branch}`
  const pageBase = `https://github.com/${owner}/${name}`

  // 门槛 1：公开、非 fork、非归档，根目录有 LICENSE
  if (repo.private || repo.fork || repo.archived) return { ok: false, reason: 'private / fork / archived' }
  if (!(await ghOk(`https://api.github.com/repos/${owner}/${name}/license`))) {
    return { ok: false, reason: '根目录没有 LICENSE' }
  }

  // 门槛 2：仓库 topics 含 biliworkshop-plugin
  if (!(repo.topics ?? []).includes(TOPIC)) return { ok: false, reason: `没有 ${TOPIC} topic` }

  // 门槛 3：npm 包存在，且 npm 的 repository 指回该仓库
  const pkgText = await rawText(`${rawBase}/package.json`)
  if (!pkgText) return { ok: false, reason: '根目录没有 package.json' }
  let pkg
  try {
    pkg = JSON.parse(pkgText)
  } catch {
    return { ok: false, reason: 'package.json 不是合法 JSON' }
  }
  const pkgName = typeof pkg.name === 'string' ? pkg.name.trim() : ''
  if (!pkgName) return { ok: false, reason: 'package.json 没有 name' }

  const npmMetaRes = await fetch(`https://registry.npmjs.org/${encodeURIComponent(pkgName)}`)
  if (!npmMetaRes.ok) return { ok: false, reason: `npm 上没有包 ${pkgName}` }
  const npmMeta = await npmMetaRes.json()
  const latest = npmMeta['dist-tags']?.latest
  const versionInfo = latest ? npmMeta.versions?.[latest] : null
  if (!versionInfo) return { ok: false, reason: `npm 上 ${pkgName} 没有可用版本` }

  const expected = `https://github.com/${owner}/${name}`.toLowerCase()
  if (normalizeRepo(versionInfo.repository ?? pkg.repository) !== expected) {
    return { ok: false, reason: 'npm 包的 repository 没指回该仓库' }
  }

  // 门槛 4：根目录合法 manifest + 入口文件
  const manifestText = await rawText(`${rawBase}/manifest.json`)
  if (!manifestText) return { ok: false, reason: '根目录没有 manifest.json' }
  let manifest
  try {
    manifest = JSON.parse(manifestText)
  } catch {
    return { ok: false, reason: 'manifest.json 不是合法 JSON' }
  }
  if (typeof manifest.id !== 'string' || !manifest.id.trim()) return { ok: false, reason: 'manifest 缺少 id' }
  if (manifest.id.startsWith('biliworkshop.')) return { ok: false, reason: 'id 用了保留前缀 biliworkshop.' }
  const entry = pickEntry(manifest)
  if (!entry) return { ok: false, reason: 'manifest 没有入口字段' }
  if (!(await rawText(`${rawBase}/${String(entry).replace(/^\.?\//, '')}`))) {
    return { ok: false, reason: `入口文件不存在: ${entry}` }
  }

  // sha256：下载 npm tarball 现算
  const tarball = versionInfo.dist?.tarball
  if (!tarball) return { ok: false, reason: 'npm 版本没有 tarball 地址' }
  const tarballRes = await fetch(tarball, { headers: { 'user-agent': UA } })
  if (!tarballRes.ok) return { ok: false, reason: 'npm tarball 下载失败' }
  const buf = Buffer.from(await tarballRes.arrayBuffer())
  const sha256 = createHash('sha256').update(buf).digest('hex')

  return {
    ok: true,
    plugin: {
      id: manifest.id,
      name: manifest.name ?? manifest.displayName ?? pkgName,
      description: manifest.description ?? pkg.description ?? '',
      author: owner,
      repository: pageBase,
      npmPackage: pkgName,
      version: latest,
      apiVersion: manifest.apiVersion ?? null,
      permissions: manifest.permissions ?? [],
      keywords: manifest.keywords ?? pkg.keywords ?? [],
      sha256,
      updatedAt: npmMeta.time?.[latest] ?? repo.pushed_at ?? null,
    },
  }
}

const registry = JSON.parse(await readFile(path.join(ROOT, 'registry.json'), 'utf8'))
const communityIds = new Set((registry.plugins ?? []).map((p) => p.id))

const repos = (await searchRepos()).sort(
  (a, b) => (b.stargazers_count ?? 0) - (a.stargazers_count ?? 0),
)
log(`搜索到 ${repos.length} 个 topic:${TOPIC} 的仓库`)

const plugins = []
const seenIds = new Set()
const skipped = []

for (const repo of repos) {
  try {
    const result = await checkRepo(repo)
    if (!result.ok) {
      skipped.push([repo.full_name, result.reason])
      continue
    }
    if (communityIds.has(result.plugin.id)) {
      skipped.push([repo.full_name, `id 与社区插件冲突: ${result.plugin.id}`])
      continue
    }
    if (seenIds.has(result.plugin.id)) {
      skipped.push([repo.full_name, `id 重复: ${result.plugin.id}`])
      continue
    }
    seenIds.add(result.plugin.id)
    plugins.push(result.plugin)
  } catch (err) {
    skipped.push([repo.full_name, `检查出错: ${err.message}`])
  }
}

plugins.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))

const out = { schemaVersion: 1, generatedAt: new Date().toISOString(), plugins }
await writeFile(path.join(ROOT, 'community.json'), JSON.stringify(out, null, 2) + '\n')

log(`✓ 收录 ${plugins.length} 个未审核插件 → community.json`)
for (const p of plugins) log(`  + ${p.id}@${p.version}  (${p.npmPackage})`)
if (skipped.length) {
  log(`跳过 ${skipped.length} 个：`)
  for (const [repoName, reason] of skipped) log(`  - ${repoName}: ${reason}`)
}
