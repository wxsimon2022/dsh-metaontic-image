import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  compareVersions,
  isSupportedNode,
  notesFor,
  publicReleaseNotes,
  readArguments,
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

describe('release arguments and runtime', () => {
  it('requires an explicit stable version', () => {
    expect(readArguments([])).toMatchObject({ help: true })
    expect(() => readArguments(['patch'])).toThrow(/X.Y.Z/)
    expect(readArguments(['0.0.5', '--dry-run', '--notes=.local/release-plan.json'])).toMatchObject({
      dryRun: true,
      notes: '.local/release-plan.json',
      version: '0.0.5',
    })
  })

  it('accepts resume with the same version', () => {
    expect(readArguments(['0.0.5', '--resume'])).toMatchObject({ resume: true, version: '0.0.5' })
  })

  it('requires Node 22.19+ or 24+', () => {
    expect(isSupportedNode('22.19.0')).toBe(true)
    expect(isSupportedNode('22.18.0')).toBe(false)
    expect(isSupportedNode('23.9.0')).toBe(false)
    expect(isSupportedNode('24.0.0')).toBe(true)
    expect(isSupportedNode('20.20.2')).toBe(false)
  })
})

describe.runIf(isSupportedNode())('release workflow', () => {
  function withReleaseRepo(run: (repo: string, git: (...args: string[]) => string) => void) {
    const repo = mkdtempSync(join(tmpdir(), 'image-release-test-'))
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    try {
      git('init', '-b', 'master')
      git('config', 'user.name', 'Release Test')
      git('config', 'user.email', 'release@example.test')
      git('config', 'commit.gpgsign', 'false')
      git('config', 'tag.gpgSign', 'false')
      mkdirSync(join(repo, 'scripts'))
      copyFileSync(new URL('../scripts/release.mjs', import.meta.url), join(repo, 'scripts/release.mjs'))
      writeFileSync(join(repo, 'package.json'), '{"name":"release-test","version":"0.0.5"}\n')
      writeFileSync(join(repo, '.gitignore'), '.local/\n.release/\n')
      git('add', '.')
      git('commit', '-m', 'Initial release')
      git('tag', '-a', 'v0.0.5', '-m', 'Initial release')
      mkdirSync(join(repo, '.local'))
      writeFileSync(join(repo, '.local/npm-cli.js'), `
        const fs = require('node:fs')
        const path = require('node:path')
        const args = process.argv.slice(2)
        fs.appendFileSync('.local/npm.log', JSON.stringify(args) + '\\n')
        if (args[0] === 'view') console.log(process.env.TEST_PUBLISHED)
        if (args[0] === 'pack') {
          const dir = args[args.indexOf('--pack-destination') + 1]
          const version = require('../package.json').version
          const filename = 'release-test-' + version + '.tgz'
          fs.copyFileSync('package.json', path.join(dir, filename))
          console.log(JSON.stringify([{ filename }]))
        }
      `)
      run(repo, git)
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  }

  function release(repo: string, published: string[], ...args: string[]) {
    return spawnSync(process.execPath, ['scripts/release.mjs', ...args], {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, npm_execpath: join(repo, '.local/npm-cli.js'), TEST_PUBLISHED: JSON.stringify(published) },
    })
  }

  function npmCalls(repo: string): string[][] {
    return readFileSync(join(repo, '.local/npm.log'), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  }

  it('rebuilds an unpublished tag without changing its manifest and verifies the same archive it publishes', () => {
    withReleaseRepo((repo, git) => {
      git('init', '--bare', '.local/origin')
      git('remote', 'add', 'origin', '.local/origin')
      writeFileSync(join(repo, '.local/release-plan.json'), 'invalid JSON')
      mkdirSync(join(repo, '.release/0.0.5'), { recursive: true })
      writeFileSync(join(repo, '.release/0.0.5/release-test-0.0.5.tgz'), 'stale archive')
      const manifest = readFileSync(join(repo, 'package.json'), 'utf8')
      const result = release(repo, [], '0.0.5', '--resume')
      expect(result.status, result.stderr).toBe(0)
      expect(readFileSync(join(repo, 'package.json'), 'utf8')).toBe(manifest)
      const calls = npmCalls(repo)
      const check = calls.find((args) => args[1] === 'pack:check')
      const publish = calls.find((args) => args[0] === 'publish')
      expect(check?.[3]).toBe(publish?.[1])
      expect(readFileSync(publish![1], 'utf8')).toBe(manifest)
      expect(git('ls-remote', '--refs', 'origin')).toContain('refs/tags/v0.0.5')
    })
  })

  it('only pushes Git when a resumed version is already on npm', () => {
    withReleaseRepo((repo, git) => {
      git('init', '--bare', '.local/origin')
      git('remote', 'add', 'origin', '.local/origin')
      const result = release(repo, ['0.0.5'], '0.0.5', '--resume')
      expect(result.status, result.stderr).toBe(0)
      expect(npmCalls(repo).map(([command]) => command)).toEqual(['view'])
      expect(git('ls-remote', '--refs', 'origin')).toContain('refs/heads/master')
    })
  })

  it('stops before publishing when the remote rejects atomic push', () => {
    withReleaseRepo((repo, git) => {
      git('init', '--bare', '.local/origin')
      git('--git-dir=.local/origin', 'config', 'receive.advertiseAtomic', 'false')
      git('remote', 'add', 'origin', '.local/origin')
      const result = release(repo, ['0.0.5'], '0.0.6')
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('push --atomic --dry-run')
      expect(npmCalls(repo).some(([command]) => command === 'publish')).toBe(false)
      expect(git('ls-remote', '--refs', 'origin')).toBe('')
      expect(git('tag', '-l', 'v0.0.6')).toBe('v0.0.6')
    })
  })

  it('stops before publishing when the remote cannot be queried', () => {
    withReleaseRepo((repo, git) => {
      git('remote', 'add', 'origin', '.local/missing')
      const result = release(repo, ['0.0.5'], '0.0.6')
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('ls-remote')
      expect(npmCalls(repo).map(([command]) => command)).toEqual(['view'])
      expect(git('status', '--porcelain')).toBe('')
    })
  })
})
