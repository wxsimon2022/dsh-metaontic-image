import { describe, expect, it } from 'vitest'

import {
  compareVersions,
  validate,
  forTag,
  plan,
  notesFor,
  publicReleaseNotes,
  validateVersionAdvance,
} from '../scripts/release.mjs'

describe('release versioning', () => {
  it('compares versions numerically', () => {
    expect(compareVersions('0.0.10', '0.0.9')).toBe(1)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('0.9.9', '1.0.0')).toBe(-1)
  })

  it('advances one step at a time', () => {
    expect(() => validateVersionAdvance('0.0.5', '0.0.4')).not.toThrow()
    expect(() => validateVersionAdvance('0.0.6', '0.0.4')).toThrow(/不得跳号/)
    expect(() => validateVersionAdvance('0.1.0', '0.0.4')).toThrow(/不得跳号/)
    expect(() => validateVersionAdvance('0.1.0', '0.0.99')).not.toThrow()
    expect(() => validateVersionAdvance('1.0.0', '0.9.99')).not.toThrow()
  })
})

describe('release notes', () => {
  it('accepts only 新增 and 优化 entries', () => {
    expect(notesFor(['新增：图片筛选。', '优化：预览更快。'])).toHaveLength(2)
    expect(() => notesFor(['修复：偶发白屏。'])).toThrow(/修复项请并入/)
    expect(() => notesFor(['新增：'])).toThrow(/更新说明/)
  })

  it('limits the notes body to 100 characters', () => {
    expect(() => notesFor([`新增：${'图'.repeat(100)}`])).not.toThrow()
    expect(() => notesFor([`新增：${'图'.repeat(101)}`])).toThrow(/100 字上限/)
  })

  it('renders public notes by category', () => {
    expect(publicReleaseNotes('0.0.5', ['新增：图片筛选。', '优化：预览更快。'])).toBe(
      'dsh-metaontic-image v0.0.5\n\n新增\n- 图片筛选。\n\n优化\n- 预览更快。\n',
    )
  })
})

describe('tag publishing', () => {
  const pkg = {
    name: 'dsh-metaontic-image', version: '0.0.12',
    releaseNotes: { version: '0.0.12', prerelease: false, items: ['优化：发布流程。'] },
  }
  const registry = {
    name: pkg.name,
    versions: { '0.0.11': {}, '0.0.12': { dist: { integrity: 'sha512-good' } } },
    'dist-tags': { latest: '0.0.11' },
  }

  it('binds version, notes and exact stable tag', () => {
    validate(pkg, 'v0.0.12')
    for (const tag of ['v0.0.13', 'v0.0.12-beta', 'v0.0.012']) {
      expect(() => validate(pkg, tag)).toThrow()
    }
    expect(() => validate({ ...pkg, version: '0.0.13' }, 'v0.0.13')).toThrow()
    expect(() => validate({ ...pkg, name: 'other' }, 'v0.0.12')).toThrow()
  })

  it.each(['0.0.13', 'v0.0.13'])('builds %s without reusing old release notes', tag => {
    const prepared = forTag(pkg, tag)
    expect(prepared.version).toBe('0.0.13')
    expect(prepared.releaseNotes.version).toBe(prepared.version)
    expect(prepared.releaseNotes.items).not.toEqual(pkg.releaseNotes.items)
    expect(pkg.version).toBe('0.0.12')
  })

  it('keeps custom notes for the target version', () => {
    expect(forTag(pkg, 'v0.0.12').releaseNotes.items).toEqual(pkg.releaseNotes.items)
  })

  it('rejects malformed tags, prereleases and rollback', () => {
    for (const tag of ['vv0.0.13', '0.0.13-beta', 'v0.0.013', '0.0.11', '0.0.100', 'other', '']) {
      expect(() => forTag(pkg, tag)).toThrow()
    }
  })

  it('allows only the next public version even when latest is stale', () => {
    plan(registry, '0.0.13')
    expect(() => plan(registry, '0.0.12')).toThrow()
    expect(() => plan(registry, '0.0.14')).toThrow()
  })

  it('allows the reserved 0.0.13 gap only from current 0.0.12', () => {
    const current = { ...registry, 'dist-tags': { latest: '0.0.12' } }
    plan(current, '0.0.14')
    expect(() => plan(current, '0.0.15')).toThrow()
    expect(() => plan({ ...current, versions: { ...current.versions, '0.0.14': {} } }, '0.0.14')).toThrow()
  })

  it('waits for review and promotes only matching bytes', () => {
    expect(plan(registry, '0.0.13', 'sha512-good')).toBe('pending')
    expect(() => plan(registry, '0.0.12', 'sha512-bad')).toThrow(/SHA512/)
    expect(plan(registry, '0.0.12', 'sha512-good')).toBe('promote')
    expect(plan({ ...registry, 'dist-tags': { latest: '0.0.12' } }, '0.0.12', 'sha512-good')).toBe('current')
  })

  it('never rolls latest back on a finalize retry', () => {
    expect(() => plan(registry, '0.0.11', 'sha512-good')).toThrow(/Newer/)
    expect(() => plan({ ...registry, 'dist-tags': { latest: '0.0.13' } }, '0.0.12', 'sha512-good')).toThrow(/rollback/)
  })
})
