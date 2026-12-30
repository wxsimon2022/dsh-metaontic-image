import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const name = 'dsh-metaontic-image'
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const versionPattern = /^(?:[0-9])\.(?:[0-9])\.(?:0|[1-9][0-9]?)$/

export const NOTES_LIMIT = 100
export const NOTES_CATEGORIES = ['新增', '优化']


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


// The tag is authoritative. Only the unprivileged build writes its local manifest.
export function forTag(source, tag, now = new Date()) {
  assert.equal(typeof tag, 'string')
  const version = tag.replace(/^v/, '')
  assert.ok(isValidStableVersion(version), 'Expected X.Y.Z or vX.Y.Z')
  assert.ok(compareVersions(version, source.version) >= 0, 'Tag predates source version')
  const items = source.releaseNotes?.version === version
    ? source.releaseNotes.items
    : [`优化：更新 MetaOntic Image 安装包至 ${version}。`]
  const pkg = {
    ...source, version,
    releaseNotes: { version, prerelease: false, publishedAt: now.toISOString(), items },
  }
  validate(pkg, tag)
  return pkg
}

export function validate(pkg, tag) {
  assert.equal(pkg.name, name)
  assert.ok(isValidStableVersion(pkg.version))
  assert.ok(tag === pkg.version || tag === 'v' + pkg.version)
  assert.equal(pkg.releaseNotes.version, pkg.version)
  assert.equal(pkg.releaseNotes.prerelease, false)
  notesFor(pkg.releaseNotes.items)
  assert.ok(!pkg.private && !pkg.publishConfig)
}

export function plan(metadata, version, integrity) {
  assert.equal(metadata.name, name)
  const stable = Object.keys(metadata.versions).filter(v => /^\d+\.\d+\.\d+$/.test(v))
  const highest = stable.sort(compareVersions).at(-1)
  assert.ok(highest && stable.every(isValidStableVersion), 'Unexpected npm versions')
  const latest = metadata['dist-tags'].latest
  assert.ok(isValidStableVersion(latest) && compareVersions(latest, version) <= 0, 'Refusing latest rollback')
  if (!integrity) {
    // Both 0.0.13 tags were consumed by failed releases. Preserve them.
    if (highest === '0.0.12' && latest === highest && version === '0.0.14') return
    validateVersionAdvance(version, highest)
    return
  }
  assert.ok(compareVersions(highest, version) <= 0, 'Newer release already exists')
  if (!metadata.versions[version]) return 'pending'
  assert.equal(metadata.versions[version].dist.integrity, integrity, 'npm SHA512 mismatch')
  return latest === version ? 'current' : 'promote'
}

export function checkPack(file, version) {
  const entries = json(file)
  assert.equal(entries.length, 1)
  const [pack] = entries
  assert.equal(pack.name, name)
  assert.equal(pack.version, version)
  assert.equal(pack.filename, name + '-' + version + '.tgz')
  const bytes = readFileSync(join(dirname(file), pack.filename))
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64')
  assert.equal(pack.integrity, integrity)
  return integrity
}

async function registry() {
  const response = await fetch('https://registry.npmjs.org/' + name, {
    headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(12000),
  })
  assert.ok(response.ok, 'npm registry HTTP ' + response.status)
  return response.json()
}

async function main([command, tag, file]) {
  const pkg = forTag(json('package.json'), tag)
  const { version } = pkg
  if (command === 'prepare') {
    writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n')
    return
  }
  if (command === 'validate') return
  if (command === 'registry') return plan(await registry(), version)
  const integrity = checkPack(file, version)
  if (command === 'pack') return
  if (command === 'plan') {
    const state = plan(await registry(), version, integrity)
    assert.notEqual(state, 'pending')
    console.log(state)
    return
  }
  assert.ok(['verify', 'verify-latest'].includes(command))
  const deadline = Date.now() + (command === 'verify' ? 20 : 4) * 60000
  do {
    const state = plan(await registry(), version, integrity)
    if (state === 'current' || (command === 'verify' && state === 'promote')) return
    await sleep(15000)
  } while (Date.now() < deadline)
  throw new Error('npm review or latest pending. Retry finalize only.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2))
}
