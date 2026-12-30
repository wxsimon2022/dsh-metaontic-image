/** Read-only storage accounting for the gallery storage panel. */
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolveRequestImageCacheDir } from './request-cache.js'

/** Directory scans are cached for this long; the panel is read-only. */
export const STORAGE_STATS_TTL_MS = 10 * 60 * 1000

export interface StorageStats {
  attachments: { count: number; bytes: number }
  requestImages: { count: number; bytes: number }
  orphans: { count: number; bytes: number; ids: string[] }
  scannedAt: number
}

interface TreeScan {
  count: number
  bytes: number
  files: { name: string; bytes: number }[]
}

function resolveDshHome(): string {
  return process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
}

export function resolveAttachmentsRoot(home = resolveDshHome()): string {
  return join(home, 'attachments', 'v1', 'objects')
}

async function scanTree(root: string, keepNames: boolean): Promise<TreeScan> {
  const result: TreeScan = { count: 0, bytes: 0, files: [] }
  const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => [])
  let next = 0
  async function worker(): Promise<void> {
    while (next < entries.length) {
      const entry = entries[next++]!
      if (!entry.isFile()) continue
      const info = await stat(join(entry.parentPath, entry.name)).catch(() => undefined)
      if (!info?.isFile()) continue
      result.count++
      result.bytes += info.size
      if (keepNames) result.files.push({ name: entry.name, bytes: info.size })
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, entries.length) }, worker))
  return result
}

type ScanPair = [TreeScan, TreeScan]
let baseCache: { at: number; key: string; scans: ScanPair } | null = null
const pending = new Map<string, Promise<ScanPair>>()

/** Drop the cached directory scan (used by tests and a manual refresh). */
export function resetStorageStatsCache(): void {
  pending.clear()
  baseCache = null
}

export async function collectStorageStats(
  attachmentIds: Iterable<string>,
  options: { attachmentsRoot?: string; requestImagesRoot?: string; now?: number; ttlMs?: number } = {},
): Promise<StorageStats> {
  const now = options.now ?? Date.now()
  const ttl = options.ttlMs ?? STORAGE_STATS_TTL_MS
  // Only an explicit attachments root isolates a test; the request cache root
  // changes with settings and is compared through the cache key below.
  const injected = options.attachmentsRoot !== undefined
  const attachmentsRoot = options.attachmentsRoot ?? resolveAttachmentsRoot()
  const requestImagesRoot = options.requestImagesRoot ?? resolveRequestImageCacheDir(resolveDshHome())
  const key = JSON.stringify([attachmentsRoot, requestImagesRoot])
  if (!injected && baseCache?.key === key && now - baseCache.at < ttl) {
    return buildStats(...baseCache.scans, attachmentIds, baseCache.at)
  }
  let task = pending.get(key)
  if (!task) {
    task = Promise.all([scanTree(attachmentsRoot, true), scanTree(requestImagesRoot, false)])
    pending.set(key, task)
  }
  try {
    const scans = await task
    if (!injected && pending.get(key) === task) baseCache = { at: now, key, scans }
    return buildStats(...scans, attachmentIds, now)
  } finally {
    if (pending.get(key) === task) pending.delete(key)
  }
}

function buildStats(attachments: TreeScan, requestImages: TreeScan, attachmentIds: Iterable<string>, now: number): StorageStats {
  const refs = new Set<string>()
  for (const id of attachmentIds) {
    const value = String(id)
    refs.add(value)
    refs.add(value.replace(/^sha256:/, ''))
  }
  const orphans = attachments.files
    .filter(file => !refs.has(file.name) && !refs.has('sha256:' + file.name))
    .map(file => ({ id: 'sha256:' + file.name, bytes: file.bytes }))
  return {
    attachments: { count: attachments.count, bytes: attachments.bytes },
    requestImages: { count: requestImages.count, bytes: requestImages.bytes },
    orphans: {
      count: orphans.length,
      bytes: orphans.reduce((sum, entry) => sum + entry.bytes, 0),
      ids: orphans.map(entry => entry.id),
    },
    scannedAt: now,
  }
}

export interface StorageStatsRouteDeps {
  /** Effective request-image cache root, matching the directory pruning maintains. */
  requestImagesRoot?: string
}

/** POST {attachmentIds: string[]} -> read-only usage numbers. */
export async function serveStorageStats(req: IncomingMessage, res: ServerResponse, deps: StorageStatsRouteDeps = {}): Promise<void> {
  if (req.method !== 'POST') return jsonError(res, 405, 'method-not-allowed')
  if (!sameOrigin(req)) return jsonError(res, 403, 'origin-rejected')
  let body: string
  try {
    body = await readBody(req, 2 * 1024 * 1024)
  } catch {
    return jsonError(res, 413, 'request-too-large')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return jsonError(res, 400, 'invalid-request')
  }
  const ids = (parsed as { attachmentIds?: unknown } | null)?.attachmentIds
  if (!Array.isArray(ids)) return jsonError(res, 400, 'invalid-request')
  const stats = await collectStorageStats(ids.filter((id): id is string => typeof id === 'string'), deps.requestImagesRoot === undefined ? {} : { requestImagesRoot: deps.requestImagesRoot })
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(stats))
}

function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin
  const host = req.headers.host
  if (origin !== undefined && host !== undefined && origin !== 'http://' + host && origin !== 'https://' + host) return false
  return true
}

async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    bytes += buffer.byteLength
    if (bytes > limit) throw new Error('request too large')
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function jsonError(res: ServerResponse, status: number, code: string): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ error: code }))
}
