# biliworkshop registry

BiliWorkshop 插件商店的索引仓库（独立仓库，不放在主程序仓库里）。

## 目录

- `registry.json` — 社区区（`biliworkshop社区`），只放 BiliWorkshop 自己维护的插件；条目由主仓库的发布流程在发布社区插件时自动写入（首次发布前为空数组）。
- `community.json` — 未审核区索引，GitHub Actions 自动生成，**不要手改**。
- `latest.json` — 主程序更新清单（版本、发布日期、Release 正文、下载地址、sha256、大小），由主仓库发版 workflow 在推送 tag `vX.Y.Z` 时自动写入，**不要手改**。
- `scripts/validate-registry.mjs` — 校验 `registry.json`。
- `scripts/build-community.mjs` — 抓 `topic:biliworkshop-plugin` → 核对 4 条门槛 → 生成 `community.json`。
- `.github/workflows/update-community.yml` — 每小时跑一次 + 手动触发，生成后发布到 GitHub Pages。

## 首次启用

1. 把本目录作为独立仓库的根目录 push 上去（仓库名 `biliworkshop-registry`，主仓库 `store-config.ts` 里的地址按 `DouDouLi-YouTang/biliworkshop-registry` 生成）。
2. 仓库必须是公开的，Pages 与 jsDelivr 才能读取。
3. 仓库 Settings → Pages → Source 选 **GitHub Actions**。
4. Actions 里手动跑一次 `update-community`，确认 `community.json` 生成成功。
5. 社区插件由主仓库的发布流程写入 `registry.json`；主程序发版时写入 `latest.json`；写入后 push 到 `main` 会触发 `update-community` 重新发布 Pages。
6. 索引与更新清单地址（Pages）：
   - `https://<owner>.github.io/<repo>/registry.json`
   - `https://<owner>.github.io/<repo>/community.json`
   - `https://<owner>.github.io/<repo>/latest.json`

## 未审核区收录门槛（4 条全满足才收录）

1. 公开 GitHub 仓库，根目录有 `LICENSE`；
2. 仓库 topics 含 `biliworkshop-plugin`；
3. npm 包的 `repository` 指回这个 GitHub 仓库；
4. 仓库根目录有合法 `manifest.json`（`id` 不能以 `biliworkshop.` 开头）和入口文件。

## 入口字段

`build-community.mjs` 的 `pickEntry(manifest)` 依次读 `entry` / `main` / `entryPoint` 找入口文件；BiliWorkshop 插件的入口字段是 `manifest.entry`。

## 本地试跑

```bash
GITHUB_TOKEN=ghp_xxx node scripts/validate-registry.mjs
GITHUB_TOKEN=ghp_xxx node scripts/build-community.mjs
```
