// 商户站点发布。子模块只跟随主仓库锁定的提交。
import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const ui = resolve(import.meta.dirname, '..')
const web = resolve(ui, process.env.PORTAL_WEB_ROOT || 'dist')
const git = (...args) =>
  execFileSync('git', args, { cwd: ui, encoding: 'utf8' }).trim()
const parent = git('rev-parse', '--show-superproject-working-tree')
const storage = git('rev-parse', '--absolute-git-dir')
const backup = join(storage, 'portal-previous-index.json')
const lock = join(
  parent ? git('-C', parent, 'rev-parse', '--absolute-git-dir') : storage,
  'portal-release.lock',
)
const index = join(web, 'index.html')

function sync() {
  if (parent) {
    git(
      '-C',
      parent,
      'submodule',
      'update',
      '--init',
      '--checkout',
      '--',
      'vendor/v0-ui',
    )
  } else {
    // 独立克隆使用当前分支显式设置的上游，绝不猜测 V0 的分支名。
    const branch = git('branch', '--show-current')
    if (!branch || !git('rev-parse', '--abbrev-ref', '@{upstream}'))
      throw Error('请先设置当前分支的上游')
    git('pull', '--ff-only')
    if (git('rev-parse', 'HEAD') !== git('rev-parse', '@{upstream}'))
      throw Error('存在未推送的本地提交')
  }
}

function directory(dir) {
  if (!existsSync(dir)) {
    mkdirSync(dir)
    chmodSync(dir, 0o755)
  }
  if (!lstatSync(dir).isDirectory())
    throw Error('发布目标必须是普通目录 ' + dir)
}

function replace(file, data, mode = 0o644) {
  const tmp = file + '.' + randomUUID()
  try {
    writeFileSync(tmp, data, { mode, flag: 'wx' })
    chmodSync(tmp, mode)
    renameSync(tmp, file)
  } finally {
    rmSync(tmp, { force: true })
  }
}

function switchIndex(html) {
  if (existsSync(index)) {
    if (!lstatSync(index).isFile()) throw Error('站点入口必须是普通文件')
    const previous = readFileSync(index, 'utf8')
    if (previous === html) return
    replace(backup, JSON.stringify({ web, html: previous }), 0o600)
  }
  replace(index, html)
}

function publishFiles(source, dest) {
  directory(dest)
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const from = join(source, entry.name)
    const to = join(dest, entry.name)
    if (entry.isDirectory()) publishFiles(from, to)
    else if (!entry.isFile()) throw Error('不支持的构建文件 ' + from)
    else if (to !== index) replace(to, readFileSync(from))
  }
}

// 主仓库持有同一发布锁。先准备页面，后台就绪后再替换 HTML，保留旧哈希资源。
export async function publishSite(beforeSwitch = () => {}) {
  if (git('status', '--porcelain'))
    throw Error('V0 工作区有改动，请先检查 git status')
  if (
    parent &&
    git('rev-parse', 'HEAD') !==
      git('-C', parent, 'rev-parse', 'HEAD:vendor/v0-ui')
  )
    throw Error('V0 与主仓库锁定版本不一致，请运行 npm run upgrade')
  if (web === ui || (process.env.PORTAL_WEB_ROOT && !existsSync(index)))
    throw Error('请核对 PORTAL_WEB_ROOT 指向的现有站点')
  const out = mkdtempSync(join(tmpdir(), 'portal-ui-'))
  try {
    const run = (cmd, args) =>
      execFileSync(cmd, args, {
        cwd: ui,
        stdio: 'inherit',
        env: { ...process.env, VITE_API_MODE: 'http' },
      })
    const install = ['install', '--frozen-lockfile', '--prod=false']
    if (spawnSync('pnpm', ['--version'], { cwd: ui }).error?.code === 'ENOENT')
      run('npx', ['--yes', 'pnpm@10', ...install])
    else run('pnpm', install)
    run('node_modules/.bin/vue-tsc', ['-b'])
    run('node_modules/.bin/vite', ['build', '--outDir', out])
    const html = readFileSync(join(out, 'index.html'), 'utf8')
    if (!html.trim()) throw Error('构建入口为空')
    publishFiles(out, web)
    await beforeSwitch()
    switchIndex(html)
    console.log('V0 HTTP 页面已发布', git('rev-parse', '--short', 'HEAD'), web)
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

async function main(action) {
  if (
    !['upgrade', 'deploy', 'rollback'].includes(action) ||
    process.argv.length !== 3
  )
    throw Error('用法 npm run upgrade / npm run deploy / npm run rollback')
  mkdirSync(lock)
  try {
    if (action === 'rollback') {
      if (!existsSync(backup)) throw Error('没有上一版页面备份')
      const saved = JSON.parse(readFileSync(backup, 'utf8'))
      if (saved.web !== web || !saved.html || !existsSync(index))
        throw Error('请核对站点目录和备份')
      directory(web)
      switchIndex(saved.html)
      console.log('已恢复上一版页面入口', web)
    } else if (action === 'upgrade') {
      if (git('status', '--porcelain'))
        throw Error('V0 工作区有改动，请先检查 git status')
      sync()
      // 加载刚检出的发布逻辑。
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          "import {publishSite} from './scripts/release.mjs'; await publishSite()",
        ],
        { cwd: ui, stdio: 'inherit' },
      )
    } else await publishSite()
  } finally {
    rmdirSync(lock)
  }
}

if (import.meta.main) {
  try {
    await main(process.argv[2])
  } catch (error) {
    console.error('V0 发布失败', error.message)
    process.exitCode = 1
  }
}
