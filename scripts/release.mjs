#!/usr/bin/env node
/** Explicitly invoked release command. --dry-run never writes, commits, publishes or pushes. */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const defaultRegistry = 'https://registry.npmjs.org'
const versionPattern = /^(?:[0-9])\.(?:[0-9])\.(?:0|[1-9][0-9]?)$/
const tagPattern = /^v[0-9]\.[0-9]\.(?:0|[1-9][0-9]?)$/
const npmCache = process.env.RELEASE_NPM_CACHE || path.join(tmpdir(), 'dsh-metaontic-image-npm-cache')

export const NOTES_LIMIT = 100
export const NOTES_CATEGORIES = ['新增', '优化']

const help = `一键发布 dsh-metaontic-image（准备好完整更新说明后执行）：
版本号格式为 X.Y.Z：X、Y 各为 0–9，Z 为 0–99。严格按序进位：默认每次只升第三位，
第三位到 99 后才升第二位并归零；不得跳号。
更新说明只写「新增」与「优化」两类，修复并入优化，合计不超过 ${NOTES_LIMIT} 字。
  npm run release -- 0.0.6
  npm run release -- 0.0.6 --dry-run
  npm run release -- 0.0.6 --notes .local/release-plan.json
  npm run release -- 0.0.6 --resume

流程：检查分支/版本/工作区 → 更新 package.json 与说明 → 类型检查、测试、构建、打包并验证 →
提交并打 vX.Y.Z 标签 → 预检远端推送 → 发布官方 npm → 原子推送分支与标签。
默认读取 .local/release-plan.json；没有该文件时可不写 package.json 的 releaseNotes。
--dry-run 只显示范围与计划，不改文件、不提交、不发布、不推送。
--resume 以当前 HEAD 的同版本标签为准，已发布到 npm 时只补推 Git。
可选：--registry <npm地址> --branch <分支> --otp <验证码>
`

export function isValidStableVersion(value) {
  return versionPattern.test(String(value || ''))
}

export function compareVersions(left, right) {
  if (!isValidStableVersion(left) || !isValidStableVersion(right)) throw new Error('版本号必须为 X.Y.Z 正式版')
  const a = left.split('.').map(Number)
  const b = right.split('.').map(Number)
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1
  }
  return 0
}

/** 严格按序进位：第三位逐次加一，到 99 才进第二位；第二位到 9 后才进第一位。 */
export function validateVersionAdvance(next, previous) {
  if (!isValidStableVersion(next) || !isValidStableVersion(previous)) throw new Error('版本号必须为 X.Y.Z 正式版')
  const [nextMajor, nextMinor, nextPatch] = next.split('.').map(Number)
  const [previousMajor, previousMinor, previousPatch] = previous.split('.').map(Number)
  if (previousPatch < 99) {
    if (nextMajor === previousMajor && nextMinor === previousMinor && nextPatch === previousPatch + 1) return
    throw new Error(`v${previous} 的第三位尚未到 99，下一版只能是 v${previousMajor}.${previousMinor}.${previousPatch + 1}；不得跳号`)
  }
  if (previousMinor < 9) {
    if (nextMajor === previousMajor && nextMinor === previousMinor + 1 && nextPatch === 0) return
    throw new Error(`v${previous} 的第三位已到 99，下一版只能是 v${previousMajor}.${previousMinor + 1}.0；不得跳号`)
  }
  if (previousMajor < 9) {
    if (nextMajor === previousMajor + 1 && nextMinor === 0 && nextPatch === 0) return
    throw new Error(`v${previous} 已到达当前第二位上限，下一版只能是 v${previousMajor + 1}.0.0；不得跳号`)
  }
  throw new Error(`v${previous} 已达到当前版本格式上限，需先调整版本格式`)
}

export function notesLength(items) {
  return (items || []).reduce((total, item) => total + String(item || '').replace(/^(新增|优化|修复)：/, '').length, 0)
}

export function notesFor(items) {
  if (!Array.isArray(items)) throw new Error('更新说明必须是字符串数组')
  if (items.some((item) => typeof item === 'string' && item.startsWith('修复：'))) {
    throw new Error('更新说明只展示「新增」与「优化」：修复项请并入「优化」条目，不单列修复分类')
  }
  if (!Array.isArray(items) || !items.length || items.some((item) => typeof item !== 'string' || !/^(新增|优化)：\S/.test(item) || /[\r\n]/.test(item))) {
    throw new Error('更新说明必须是非空的「新增：…」或「优化：…」条目')
  }
  const length = notesLength(items)
  if (length > NOTES_LIMIT) throw new Error(`更新说明共 ${length} 字，超过 ${NOTES_LIMIT} 字上限`)
  return NOTES_CATEGORIES
    .filter((category) => items.some((item) => item.startsWith(`${category}：`)))
    .map((category) => ({
      category,
      items: items.filter((item) => item.startsWith(`${category}：`)).map((item) => item.slice(category.length + 1)),
    }))
}

export function publicReleaseNotes(version, items) {
  const sections = notesFor(items)
  return `dsh-metaontic-image v${version}\n\n${sections
    .map((section) => `${section.category}\n${section.items.map((item) => `- ${item}`).join('\n')}`)
    .join('\n\n')}\n`
}

export function isSupportedNode(version = process.versions.node) {
  const [major, minor] = version.split('.').map(Number)
  return (major === 22 && minor >= 19) || major >= 24
}

export function readArguments(argv) {
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) return { help: true }
  const version = argv[0]
  if (!isValidStableVersion(version)) throw new Error('版本号必须为 X.Y.Z 正式版')
  const options = {
    branch: 'master',
    dryRun: false,
    help: false,
    notes: undefined,
    otp: undefined,
    registry: process.env.NPM_REGISTRY || defaultRegistry,
    resume: false,
    version,
  }
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--resume') options.resume = true
    else if (arg === '--notes') options.notes = requiredValue(argv, ++index, '--notes')
    else if (arg.startsWith('--notes=')) options.notes = arg.slice('--notes='.length)
    else if (arg === '--registry') options.registry = requiredValue(argv, ++index, '--registry')
    else if (arg.startsWith('--registry=')) options.registry = arg.slice('--registry='.length)
    else if (arg === '--branch') options.branch = requiredValue(argv, ++index, '--branch')
    else if (arg.startsWith('--branch=')) options.branch = arg.slice('--branch='.length)
    else if (arg === '--otp') options.otp = requiredValue(argv, ++index, '--otp')
    else if (arg.startsWith('--otp=')) options.otp = arg.slice('--otp='.length)
    else throw new Error(`未知参数或缺少参数值：${arg}`)
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(options.branch) || options.branch.includes('..')) throw new Error('无效分支')
  if (options.resume && options.notes !== undefined) throw new Error('--resume 使用标签内的更新说明')
  if (!options.registry) throw new Error('npm registry 不能为空')
  if (options.dryRun && options.otp) throw new Error('--otp 只能用于正式发布，不能与 --dry-run 同用')
  return options
}

function requiredValue(argv, index, name) {
  const value = argv[index]
  if (!value || value.startsWith('--')) throw new Error(`${name} 需要参数值`)
  return value
}

function run(command, args, { allowFailure = false, capture = false, env = {}, timeout = 0 } = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    timeout,
  })
  if (result.error) throw result.error
  if (result.status !== 0 && !allowFailure) {
    const detail = capture ? `\n${`${result.stdout || ''}${result.stderr || ''}`.trim()}` : ''
    throw new Error(`${command} ${args.map((arg, index) => args[index - 1] === '--otp' ? '[已隐藏]' : arg).join(' ')} 失败（退出码 ${result.status}）${detail}`)
  }
  return result
}

function npmCommand() {
  const cli = process.env.npm_execpath
  if (cli && /npm-cli\.js$/.test(cli)) return [process.execPath, cli]
  return [process.platform === 'win32' ? 'npm.cmd' : 'npm']
}

function npm(args, options = {}) {
  const [command, ...prefix] = npmCommand()
  return run(command, [...prefix, ...args], {
    ...options,
    env: { ...options.env, npm_config_cache: npmCache },
  })
}

function git(args, options = {}) {
  return run('git', args, options)
}

function capture(command, args) {
  return run(command, args, { capture: true }).stdout.trim()
}

function currentBranch() {
  return capture('git', ['branch', '--show-current'])
}

function localStableTags() {
  return capture('git', ['tag', '-l', 'v*'])
    .split('\n')
    .filter((tag) => tagPattern.test(tag))
}

function publishedVersions(name, registry) {
  const result = npm([
    'view',
    name,
    'versions',
    '--json',
    `--registry=${registry}`,
    '--fetch-retries=1',
    '--fetch-timeout=30000',
  ], { allowFailure: true, capture: true, timeout: 60000 })
  if (result.status !== 0) {
    const detail = `${result.stdout || ''}${result.stderr || ''}`.trim()
    if (/E404|404 Not Found|not found/i.test(detail)) return []
    throw new Error(`读取 npm 版本失败；请检查网络与 registry。\n${detail}`)
  }
  const output = (result.stdout || '').trim()
  if (!output) return []
  const parsed = JSON.parse(output)
  return (Array.isArray(parsed) ? parsed : [parsed]).filter(isValidStableVersion)
}

function latestVersion(versions) {
  return versions.reduce((latest, version) => (!latest || compareVersions(version, latest) > 0 ? version : latest), undefined)
}

function assertNpmLogin(registry) {
  const result = npm(['whoami', `--registry=${registry}`], {
    allowFailure: true,
    capture: true,
    timeout: 60000,
  })
  if (result.status !== 0) {
    const detail = `${result.stdout || ''}${result.stderr || ''}`.trim()
    throw new Error(`npm 未登录 ${registry}。请先执行：\nnpm login --registry=${registry}\n${detail}`)
  }
  return (result.stdout || '').trim()
}

function assertCleanWorktree() {
  const status = capture('git', ['status', '--porcelain'])
  if (status) throw new Error(`工作区不干净，发布前请先提交或清理：\n${status}`)
}

function assertNoConflicts() {
  const conflicts = capture('git', ['ls-files', '-u'])
  if (conflicts) throw new Error('有未解决的合并冲突')
}

function assertTagAvailable(tag) {
  const result = git(['rev-parse', '-q', '--verify', `refs/tags/${tag}`], {
    allowFailure: true,
    capture: true,
  })
  if (result.status === 0) throw new Error(`标签 ${tag} 已存在，禁止覆盖；如仅重试发布请使用 --resume`)
}

function assertResumeTag(tag, version) {
  const result = git(['rev-parse', '-q', '--verify', `refs/tags/${tag}`], {
    allowFailure: true,
    capture: true,
  })
  if (result.status !== 0) throw new Error(`找不到标签 ${tag}，无法续跑`)
  const tagCommit = capture('git', ['rev-parse', `${tag}^{commit}`])
  const headCommit = capture('git', ['rev-parse', 'HEAD'])
  if (tagCommit !== headCommit) throw new Error(`标签 ${tag} 不在当前 HEAD，不能续跑`)
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
  if (pkg.version !== version) throw new Error(`当前 package.json 是 ${pkg.version}，与续跑版本 ${version} 不一致`)
}

function checkRemote(branch, tag, resume) {
  const branchRef = `refs/heads/${branch}`
  const tagRef = `refs/tags/${tag}`
  const refs = capture('git', ['ls-remote', '--refs', 'origin', branchRef, tagRef])
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t'))
  const remoteBranch = refs.find(([, ref]) => ref === branchRef)?.[0]
  const remoteTag = refs.find(([, ref]) => ref === tagRef)?.[0]
  if (remoteBranch) {
    const ancestor = git(['merge-base', '--is-ancestor', remoteBranch, 'HEAD'], { allowFailure: true, capture: true })
    if (ancestor.status !== 0) throw new Error(`远端 ${branch} 无法快进，请先同步 origin/${branch}`)
  }
  if (remoteTag && (!resume || remoteTag !== capture('git', ['rev-parse', tagRef]))) {
    throw new Error(`远端标签 ${tag} 已存在且不能用于本次发布`)
  }
  return ['origin', `HEAD:${branchRef}`, `${tagRef}:${tagRef}`]
}

function readPlan(file) {
  const planFile = path.resolve(root, file)
  if (!existsSync(planFile)) throw new Error(`找不到更新说明文件：${planFile}`)
  const plan = JSON.parse(readFileSync(planFile, 'utf8'))
  const items = Array.isArray(plan) ? plan : plan.items
  notesFor(items)
  return { file: planFile, items }
}

function nextPackageText(before, version, notes) {
  const pkg = JSON.parse(before)
  if (!notes && pkg.releaseNotes && pkg.releaseNotes.version !== version) {
    throw new Error(`package.json 还保留着 ${pkg.releaseNotes.version} 的 releaseNotes；发布 ${version} 时请用 --notes 提供新说明`)
  }
  pkg.version = version
  if (notes) {
    pkg.releaseNotes = {
      version,
      prerelease: false,
      publishedAt: new Date().toISOString(),
      items: notes.items,
    }
  }
  return `${JSON.stringify(pkg, null, 2)}\n`
}

function runChecks() {
  console.log('\n▶ 类型检查')
  npm(['run', 'typecheck'])
  console.log('\n▶ 测试')
  npm(['test'])
  console.log('\n▶ 构建')
  npm(['run', 'build'])
}

function packArtifact(version) {
  const out = path.join(root, '.release', version)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  console.log(`\n▶ 生成发布包 .release/${version}`)
  const result = npm(['pack', '--ignore-scripts', '--pack-destination', out, '--json'], { capture: true })
  const parsed = JSON.parse((result.stdout || '').trim())
  const record = Array.isArray(parsed) ? parsed[0] : parsed
  const filename = record?.filename
  if (!filename) throw new Error('npm pack 未返回文件名')
  return path.join(out, filename)
}

async function main(argv) {
  const options = readArguments(argv)
  if (options.help) {
    process.stdout.write(help)
    return
  }
  if (!isSupportedNode()) {
    throw new Error(`当前 Node ${process.versions.node} 不满足项目要求。请切换到 Node 22.19+ 或 24+ 后重试。`)
  }

  const { version, branch, registry, dryRun, resume } = options
  const tag = `v${version}`
  const pkgFile = path.join(root, 'package.json')
  const before = readFileSync(pkgFile, 'utf8')
  const pkg = JSON.parse(before)
  if (!pkg.name || !pkg.version) throw new Error('package.json 缺少 name 或 version')

  if (currentBranch() !== branch) throw new Error(`请在 ${branch} 分支执行，脚本不会切换分支`)
  assertNoConflicts()

  const published = publishedVersions(pkg.name, registry)
  const tags = localStableTags().map((item) => item.slice(1))
  const localLatest = latestVersion(tags)
  const latest = latestVersion([...published, ...tags])
  if (!resume && latest) {
    if (compareVersions(version, latest) <= 0) throw new Error(`目标必须高于最新正式版 v${latest}`)
    validateVersionAdvance(version, latest)
  }
  if (!resume && published.includes(version)) throw new Error(`npm 上已存在 ${version}，请换下一版本`)
  if (resume) assertResumeTag(tag, version)
  else assertTagAvailable(tag)

  const defaultPlan = '.local/release-plan.json'
  const notesPath = resume ? undefined : options.notes || (existsSync(path.join(root, defaultPlan)) ? defaultPlan : undefined)
  const notes = notesPath ? readPlan(notesPath) : undefined
  const after = resume ? before : nextPackageText(before, version, notes)
  const changed = after !== before
  const alreadyPublished = published.includes(version)

  const status = capture('git', ['status', '--short'])
  const latestLabel = latest ? `v${latest}` : '（无正式版）'
  const range = localLatest
    ? { label: `v${localLatest}..HEAD`, args: [`v${localLatest}..HEAD`, '--oneline'] }
    : { label: '最近提交', args: ['--oneline', '-20'] }
  console.log(`\n包：${pkg.name}`)
  console.log(`当前 package.json：${pkg.version}`)
  console.log(`最新正式版：${latestLabel}`)
  console.log(`目标版本：${tag}`)
  console.log(`npm registry：${registry}`)
  console.log(`分支：${branch}`)
  console.log(`工作区：\n${status || '（干净）'}`)
  console.log(`待发布范围（${range.label}）：\n${capture('git', ['log', ...range.args])}`)
  if (notes) console.log(`\n更新说明：\n${publicReleaseNotes(version, notes.items)}`)

  if (dryRun) {
    if (status) console.log('\n正式执行前需要干净的工作区。')
    checkRemote(branch, tag, resume)
    console.log('DRY RUN：已检查远端分支和标签。')
    console.log(alreadyPublished ? '正式执行：原子推送分支与标签' : '正式执行：构建并验证发布包 → 预检推送 → 发布 npm → 原子推送分支与标签')
    return
  }

  assertCleanWorktree()
  const pushRefs = checkRemote(branch, tag, resume)
  if (!alreadyPublished) {
    const latestPublished = latestVersion(published)
    if (resume && latestPublished && compareVersions(version, latestPublished) < 0) {
      throw new Error(`npm 已有更高版本 v${latestPublished}，续跑可能回退 latest`)
    }
    assertNpmLogin(registry)
  }

  let versionBefore
  let committed = false
  let tagged = resume
  try {
    if (changed) {
      versionBefore = before
      writeFileSync(pkgFile, after)
    }

    let archive
    if (!alreadyPublished) {
      runChecks()
      archive = packArtifact(version)
      console.log('\n▶ 安装并验证发布包')
      npm(['run', 'pack:check', '--', archive])
    }

    if (!resume) {
      console.log('\n▶ 提交并打标签')
      git(['add', 'package.json'])
      const staged = git(['diff', '--cached', '--quiet'], { allowFailure: true, capture: true })
      if (staged.status !== 0) git(['commit', '-m', `Release ${pkg.name} ${version}`])
      else console.log('package.json 无版本变化，直接给 HEAD 打标签')
      committed = true
      const message = notes ? publicReleaseNotes(version, notes.items) : `${pkg.name} ${version}`
      git(['tag', '-a', tag, '-m', message])
      tagged = true
    }

    console.log('\n▶ 预检远端原子推送')
    git(['push', '--atomic', '--dry-run', ...pushRefs])

    if (alreadyPublished) {
      console.log(`\n▶ npm 已存在 ${version}，跳过发布`)
    } else {
      console.log('\n▶ 发布到 npm')
      npm([
        'publish',
        archive,
        `--registry=${registry}`,
        '--access=public',
        '--tag=latest',
        ...(options.otp ? ['--otp', options.otp] : []),
      ])
    }

    console.log('\n▶ 推送分支与标签')
    git(['push', '--atomic', ...pushRefs])
  } catch (error) {
    if (versionBefore !== undefined && !committed) {
      writeFileSync(pkgFile, versionBefore)
      git(['reset', '--quiet', '--', 'package.json'], { allowFailure: true, capture: true })
      console.log(`\n已恢复 package.json 到 ${pkg.version}`)
    }
    if (tagged) console.log(`\n修复问题后执行：npm run release -- ${version} --resume`)
    else if (committed) console.log(`\n提交已保留。修复标签创建失败的原因后，重新执行 npm run release -- ${version}`)
    throw error
  }

  console.log(`\n发布完成：${pkg.name}@${version}`)
  console.log(`npm：https://www.npmjs.com/package/${pkg.name}/v/${version}`)
  console.log(`标签：${tag}`)
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (invokedPath === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`\n发布停止：${error.message}`)
    process.exitCode = 1
  })
}
