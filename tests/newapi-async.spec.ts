import { afterEach, describe, expect, it, vi } from 'vitest'
import { editOpenAICompatibleImage, fitNewApiImageSize, generateOpenAICompatibleImage, parseNewApiArtifacts } from '../src/openai-compatible.js'

afterEach(() => { vi.unstubAllGlobals() })
const signal = new AbortController().signal
const fastPoll = { pollIntervalMs: 1, pollBudgetMs: 5000 }
const BASE = 'https://ai.bileego.com/v1'
const IMAGE_URL = 'https://cdn.example.com/seedream.png'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('New API async Seedream tasks', () => {
  it.each(['doubao-seedream-5-0-pro-260628', 'doubao-seedream-5-5-261028'])(
    'submits %s to /tasks/doubao, polls the task, and downloads content_url',
    async (model) => {
      let polls = 0
      const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
        const request = String(url)
        if (request === `${BASE}/tasks/doubao`) {
          expect(init?.method).toBe('POST')
          expect(new Headers(init?.headers).get('authorization')).toBe('Bearer key')
          expect(JSON.parse(String(init?.body))).toEqual({
            model,
            prompt: 'a cat',
            size: '1920x1920',
            n: 1,
            response_format: 'url',
            watermark: false,
          })
          return json({ task_id: 'task-1' })
        }
        if (request === `${BASE}/tasks/task-1`) {
          polls += 1
          return polls === 1 ? json({ status: 'PROCESSING' }) : json({ status: 'succeeded' })
        }
        if (request === `${BASE}/tasks/task-1/artifacts`) {
          expect(init?.method).toBe('GET')
          return json({ artifacts: [
            { type: 'video', content_url: 'https://cdn.example.com/video.mp4' },
            { type: 'image', content_url: IMAGE_URL },
          ] })
        }
        if (request === IMAGE_URL) {
          return new Response(Buffer.from([0x89, 0x50, 0x4e, 0x47]), { headers: { 'content-type': 'image/png' } })
        }
        throw new Error(`unexpected fetch ${request}`)
      })
      vi.stubGlobal('fetch', fetchMock)
      const result = await generateOpenAICompatibleImage({
        provider: 'openai-compat', apiKey: 'key', baseURL: BASE,
        model, prompt: 'a cat', size: '1024x1024', newApiTask: {}, maxBytes: 1024, signal, ...fastPoll,
      })
      expect(result).toEqual({ data: new Uint8Array(Buffer.from([0x89, 0x50, 0x4e, 0x47])), mediaType: 'image/png' })
      expect(polls).toBe(2)
    },
  )

  it('edits with image references through the same task flow', async () => {
    const source = { data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), mediaType: 'image/png' as const }
    const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
      const request = String(url)
      if (request === `${BASE}/tasks/doubao`) {
        expect(JSON.parse(String(init?.body))).toMatchObject({
          model: 'doubao-seedream-5-5-261028',
          prompt: 'add a hat',
          image: [`data:image/png;base64,${Buffer.from(source.data).toString('base64')}`],
          background: 'transparent',
          output_format: 'png',
          watermark: false,
        })
        return json({ task_id: 'task-edit' })
      }
      if (request === `${BASE}/tasks/task-edit`) return json({ status: 'completed' })
      if (request === `${BASE}/tasks/task-edit/artifacts`) return json({ artifacts: [{ content_url: IMAGE_URL }] })
      if (request === IMAGE_URL) return new Response(Buffer.from('png bytes'), { headers: { 'content-type': 'image/png' } })
      throw new Error(`unexpected fetch ${request}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const result = await editOpenAICompatibleImage({
      apiKey: 'key', baseURL: BASE, model: 'doubao-seedream-5-5-261028', prompt: 'add a hat',
      sourceImages: [source], editFormat: 'newapiAsync', extraBody: { background: 'transparent' },
      maxBytes: 1024, signal, ...fastPoll,
    })
    expect(result.mediaType).toBe('image/png')
  })

  it('drops rejected optional Seedream fields and retries once', async () => {
    let submissions = 0
    const bodies: Array<Record<string, unknown>> = []
    const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
      const request = String(url)
      if (request === `${BASE}/tasks/doubao`) {
        submissions += 1
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        bodies.push(body)
        if (submissions === 1) return json({ error: { message: 'InvalidParameter: watermark is not supported' } }, 400)
        return json({ task_id: 'task-retry' })
      }
      if (request === `${BASE}/tasks/task-retry`) return json({ status: 'success' })
      if (request === `${BASE}/tasks/task-retry/artifacts`) return json({ artifacts: [{ content_url: IMAGE_URL }] })
      if (request === IMAGE_URL) return new Response(Buffer.from('png bytes'), { headers: { 'content-type': 'image/png' } })
      throw new Error(`unexpected fetch ${request}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    await generateOpenAICompatibleImage({
      provider: 'openai-compat', apiKey: 'key', baseURL: BASE, model: 'doubao-seedream-5-5-261028',
      prompt: 'a cat', size: '2048x2048', extraBody: { seed: 7, background: 'transparent' }, newApiTask: {},
      maxBytes: 1024, signal, ...fastPoll,
    })
    expect(bodies).toHaveLength(2)
    expect(bodies[0]).toMatchObject({ watermark: false, seed: 7, background: 'transparent', output_format: 'png' })
    expect(bodies[1]).not.toHaveProperty('watermark')
    expect(bodies[1]).not.toHaveProperty('seed')
    expect(bodies[1]).not.toHaveProperty('background')
    expect(bodies[1]).not.toHaveProperty('output_format')
  })

  it('drops reference images after a content-safety failure', async () => {
    let submissions = 0
    const bodies: Array<Record<string, unknown>> = []
    const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
      const request = String(url)
      if (request === `${BASE}/tasks/doubao`) {
        submissions += 1
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
        return json({ task_id: `task-${String(submissions)}` })
      }
      if (request === `${BASE}/tasks/task-1`) return json({ status: 'FAILED', fail_reason: 'OutputImageSensitiveContentDetected' })
      if (request === `${BASE}/tasks/task-2`) return json({ status: 'succeeded' })
      if (request === `${BASE}/tasks/task-2/artifacts`) return json({ artifacts: [{ type: 'image', content_url: IMAGE_URL }] })
      if (request === IMAGE_URL) return new Response(Buffer.from('png bytes'), { headers: { 'content-type': 'image/png' } })
      throw new Error(`unexpected fetch ${request}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const source = { data: new Uint8Array([1, 2, 3]), mediaType: 'image/png' as const }
    await editOpenAICompatibleImage({
      apiKey: 'key', baseURL: BASE, model: 'doubao-seedream-5-0-pro-260628', prompt: 'a portrait',
      sourceImages: [source], editFormat: 'newapiAsync', maxBytes: 1024, signal, ...fastPoll,
    })
    expect(bodies).toHaveLength(2)
    expect(bodies[0]).toHaveProperty('image')
    expect(bodies[1]).not.toHaveProperty('image')
  })

  it('adds a non-photoreal style constraint after both reference plans fail', async () => {
    const prompts: string[] = []
    let submissions = 0
    const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
      const request = String(url)
      if (request === `${BASE}/tasks/doubao`) {
        submissions += 1
        prompts.push(String((JSON.parse(String(init?.body)) as { prompt: string }).prompt))
        return json({ task_id: `task-${String(submissions)}` })
      }
      if (request.startsWith(`${BASE}/tasks/task-`)) {
        return json({ status: 'failed', error: { message: 'Real person detected by content policy' } })
      }
      throw new Error(`unexpected fetch ${request}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const source = { data: new Uint8Array([1, 2, 3]), mediaType: 'image/png' as const }
    await expect(editOpenAICompatibleImage({
      apiKey: 'key', baseURL: BASE, model: 'doubao-seedream-5-0-pro-260628', prompt: 'a portrait',
      sourceImages: [source], editFormat: 'newapiAsync', maxBytes: 1024, signal, ...fastPoll,
    })).rejects.toThrow(/Real person detected/)
    expect(prompts).toHaveLength(3)
    expect(prompts[2]).toContain('插画/绘画质感')
  })

  it('reports a failed task with its upstream reason', async () => {
    const fetchMock = vi.fn(async (url: unknown) => {
      const request = String(url)
      if (request === `${BASE}/tasks/doubao`) return json({ task_id: 'task-fail' })
      return json({ status: 'FAILED', fail_reason: 'quota exceeded for key sk-secret' })
    })
    vi.stubGlobal('fetch', fetchMock)
    const error = await generateOpenAICompatibleImage({
      provider: 'openai-compat', apiKey: 'sk-secret', baseURL: BASE, model: 'doubao-seedream-5-0-pro-260628',
      prompt: 'a cat', newApiTask: {}, maxBytes: 1024, signal, ...fastPoll,
    }).catch((cause: unknown) => cause as Error)
    expect(error.message).toMatch(/task task-fail failed/)
    expect(error.message).toContain('quota exceeded')
    expect(error.message).not.toContain('sk-secret')
  })

  it('fits the Seedream minimum pixel floor and keeps even dimensions', () => {
    expect(fitNewApiImageSize('1024x1024')).toBe('1920x1920')
    expect(fitNewApiImageSize('2048x2048')).toBe('2048x2048')
    expect(fitNewApiImageSize('2K')).toBe('2K')
  })

  it('reads only image artifacts with content_url or url', () => {
    expect(parseNewApiArtifacts({ artifacts: [{ type: 'video', content_url: 'v.mp4' }] })).toBeUndefined()
    expect(parseNewApiArtifacts({ artifacts: [
      { type: 'image/png', content_url: IMAGE_URL },
      { type: 'image', url: 'https://cdn.example.com/second.png' },
    ] })).toBe(IMAGE_URL)
  })
})
