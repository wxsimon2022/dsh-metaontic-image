/** Install the actual tarball away from the source tree and verify published DSH settings. */
import assert from 'node:assert/strict'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, mkdtemp, copyFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const providedTarball = process.argv[2] && resolve(process.argv[2])
if (!providedTarball) {
  assert.ok(existsSync(join(root, 'lib', 'index.js')), 'Run the build before pack:check')
  assert.ok(existsSync(join(root, 'lib', 'client.js')), 'Run the build before pack:check')
}
const npm = [
  process.env.npm_execpath,
  join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
].find((file) => file && file.endsWith('npm-cli.js') && existsSync(file))
assert.ok(npm, 'npm must be installed with Node for the isolated package check')
const temporaryRoot = realpathSync(tmpdir())
const home = realpathSync(await mkdtemp(join(temporaryRoot, 'dsh-metaontic-image-package-')))
const npmCache = join(home, 'npm-cache')
assert.equal(dirname(home), temporaryRoot)
assert.ok(basename(home).startsWith('dsh-metaontic-image-package-'))

try {
  let tarball = providedTarball
  if (!tarball) {
    console.log('Packing the current plugin build for an independent installation...')
    const packed = JSON.parse(execFileSync(process.execPath, [npm, 'pack', '--ignore-scripts', '--json', '--pack-destination', home], {
      cwd: root, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, npm_config_cache: npmCache },
    }))
    tarball = join(home, packed[0].filename)
  }
  const base = home
  for (const [dsh, cordis, schema, react] of [
    ['0.3.0-rc.4', '4.2.1', '3.20.1', '19.3.1'],
    ['0.2.2-rc.5', '4.1.0', '3.19.0', '18.3.1'],
  ]) {
    const home = join(base, dsh)
    await mkdir(home)
    await writeFile(join(home, 'package.json'), JSON.stringify({
      name: 'image-gen-package-verification', private: true, type: 'module', dependencies: {
        'dsh-metaontic-image': `file:${tarball.replaceAll('\\', '/')}`,
        '@deepseek-ai/cordis': cordis,
        '@deepseek-ai/schemastery': schema,
        '@deepseek-ai/dsh-app-boot': dsh,
        '@deepseek-ai/dsh-config-editor': dsh,
        '@deepseek-ai/dsh-settings': dsh,
        'schemastery-legacy': 'npm:@deepseek-ai/schemastery@3.18.2',
        react, 'react-dom': react,
        'react-test-renderer': react,
      },
    }, null, 2))
    console.log('Testing DSH', dsh, 'with React', react)
    execFileSync(process.execPath, [
      npm, 'install', '--ignore-scripts', '--no-audit', '--no-fund',
      '--registry=https://registry.npmjs.org', '--fetch-retries=1', '--fetch-timeout=30000',
    ], {
      cwd: home, stdio: 'inherit', timeout: 180_000,
      env: { ...process.env, npm_config_cache: npmCache },
    })
    assert.ok(!realpathSync(join(home, 'node_modules', 'dsh-metaontic-image')).startsWith(root), 'The installed plugin must not link to the source checkout')
    await copyFile(join(root, 'scripts', 'fixtures', 'package-settings.mjs'), join(home, 'verify.mjs'))
    for (const version of [schema, '3.18.2']) {
      execFileSync(process.execPath, [join(home, 'verify.mjs'), version], { cwd: home, stdio: 'inherit', timeout: 60_000 })
    }
  }
} finally {
  // home is a direct mkdtemp result; only this test's installation is removed.
  await rm(home, { recursive: true, force: true })
}
