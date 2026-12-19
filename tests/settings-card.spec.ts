import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement, ReactNode } from 'react'
import { ImageGenerationSettingsCard } from '../src/client/index.js'
import { METAONTIC_AI_BASE_URL, SEEDREAM_MODELS } from '../src/shared.js'

// Exercise the actual rendered form handlers without a DOM dependency. Effects
// (host subscriptions and status polling) are outside this form-action harness.
const hooks = vi.hoisted(() => ({
  values: [] as unknown[], cursor: 0, scopeEffects: [] as Array<() => unknown>,
  snapshotEffects: [] as Array<() => unknown>,
  refs: [] as Array<{ current: unknown }>, refCursor: 0,
}))
vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>()
  return {
    ...react,
    useEffect(setup: () => unknown, dependencies?: unknown[]) {
      const dependency = dependencies?.[0] as { getSnapshot?: unknown; set?: unknown; subscribe?: unknown } | undefined
      if (typeof dependency?.getSnapshot === 'function' && typeof dependency.set === 'function'
        && typeof dependency.subscribe === 'function') {
        hooks.scopeEffects.push(setup)
        return
      }
      const snapshot = dependency as { writable?: unknown; value?: unknown } | undefined
      if (snapshot !== null && typeof snapshot === 'object' && 'writable' in snapshot && 'value' in snapshot) hooks.snapshotEffects.push(setup)
    },
    useState(initial: unknown) {
      const index = hooks.cursor++
      if (!(index in hooks.values)) hooks.values[index] = typeof initial === 'function' ? initial() : initial
      return [hooks.values[index], (next: unknown) => {
        hooks.values[index] = typeof next === 'function' ? next(hooks.values[index]) : next
      }]
    },
    useRef(initial: unknown) {
      const index = hooks.refCursor++
      if (!(index in hooks.refs)) hooks.refs[index] = { current: typeof initial === 'function' ? initial() : initial }
      return hooks.refs[index]
    },
  }
})

type Element = ReactElement<Record<string, any>>
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (node === null || typeof node !== 'object' || !('props' in node)) return []
  const element = node as Element
  return [element, ...elements(element.props.children)]
}
function text(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(text).join('')
  if (node === null || typeof node === 'boolean' || node === undefined) return ''
  if (typeof node !== 'object') return String(node)
  return 'props' in node ? text((node as Element).props.children) : ''
}

function formHarness(lang = 'zh', initialValue: Record<string, unknown> = { openaiCompatBaseURL: 'https://relay.example/v1' }, provider = 'openai-compat', state: { writable?: boolean; status?: 'loading' | 'ready' | 'unavailable'; mode?: 'host' | 'memory' } = {}) {
  let stored = { ...initialValue }
  const setKey = vi.fn(async () => ({ ok: true }))
  const setSetting = vi.fn(async (field: string, value: unknown): Promise<boolean | void> => {
    stored = { ...stored, [field]: value }
  })
  /** Simulate an unsolicited host snapshot push (independent of a write resolving). */
  const hostSet = (field: string, value: unknown): void => { stored = { ...stored, [field]: value } }
  const props = {
    scope: {
      getSnapshot: () => ({ writable: true, value: stored, ...state }),
      subscribe: vi.fn(), set: setSetting,
    },
    credentials: { describe: vi.fn(), set: setKey },
    credentialsAvailable: () => true,
    locale: { getSnapshot: () => ({ active: lang }) },
  } as unknown as Parameters<typeof ImageGenerationSettingsCard>[0]
  const render = () => {
    hooks.cursor = 0
    hooks.refCursor = 0
    return ImageGenerationSettingsCard(props)
  }
  const row = () => elements(render()).find(element => element.key === provider
    && element.props.className?.startsWith('dsh-ig-provider-row'))!
  const find = (predicate: (element: Element) => boolean) => elements(row()).find(predicate)!
  // The card renders open on the plugin's own page now, so only the provider
  // row still needs a click to expand.
  find(element => element.props.className === 'dsh-ig-provider-head').props.onClick()
  return {
    setKey, setSetting, hostSet,
    row,
    expand: () => find(element => element.props.className === 'dsh-ig-provider-head').props.onClick(),
    cardText: () => text(render()),
    driverNames: () => elements(render()).filter(element => element.props.className === 'dsh-ig-provider-name').map(text),
    defaultDrivers: () => elements(render()).filter(element => element.props.name === 'dsh-ig-default-provider')
      .map(element => element.props.checked),
    settingInput: (label: string) => {
      const field = elements(render()).find(element => element.type === 'label' && text(element).startsWith(label))!
      return elements(field).find(element => element.type === 'input')!
    },
    syncScope: () => {
      for (const setup of hooks.scopeEffects.splice(0)) setup()
      // React reruns the field-sync effect when the snapshot state changes.
      hooks.snapshotEffects.splice(0)
      render()
      for (const setup of hooks.snapshotEffects.splice(0)) setup()
    },
    rowText: () => text(row()),
    typeURL: (value: string) => find(element => element.props.type === 'url').props.onChange({ target: { value } }),
    typeKey: (value: string) => find(element => element.props.type === 'password').props.onChange({ target: { value } }),
    keyValue: () => find(element => element.props.type === 'password').props.value,
    field: (label: string, value: string) => {
      const field = find(element => element.type === 'label' && text(element).startsWith(label))
      elements(field).find(element => ['input', 'textarea', 'select'].includes(String(element.type)))!.props.onChange({ target: { value } })
    },
    disabled: (label: string) => find(element => element.type === 'button' && text(element) === label).props.disabled,
    click: (label: string) => find(element => element.type === 'button' && text(element) === label).props.onClick(),
    save: () => find(element => element.type === 'form').props.onSubmit({ preventDefault() {} }),
  }
}

beforeEach(() => {
  hooks.values = []; hooks.cursor = 0; hooks.scopeEffects = []
  hooks.refs = []; hooks.refCursor = 0
})
afterEach(() => { vi.unstubAllGlobals() })

describe('settings card credential actions', () => {
  it.each(['zh', 'en'])('saves and reopens the global cloud timeout in %s', async lang => {
    const form = formHarness(lang)
    const label = lang === 'zh' ? '云端生成超时（秒）' : 'Cloud generation timeout (seconds)'
    expect(form.settingInput(label).props.value).toBe(150)
    expect(form.settingInput(label).props).toMatchObject({ min: '5', max: '3600', step: '1' })
    form.settingInput(label).props.onChange({ target: { value: '240' } })
    form.settingInput(label).props.onBlur()
    await vi.waitFor(() => expect(form.setSetting).toHaveBeenCalledWith('cloudTimeoutMs', 240_000))
    hooks.values = []
    expect(form.settingInput(label).props.value).toBe(240)
    expect(form.cardText()).toContain(lang === 'zh' ? '不影响订阅通道和 ComfyUI' : 'Does not affect subscription channels or ComfyUI')
  })

  it('offers only MetaonticAI and Volcengine even with a legacy provider and relay configured', () => {
    const form = formHarness('zh', {
      provider: 'google',
      openaiCompatChannels: [{ id: 'relay-b', label: 'Relay B', keyRef: 'relay-b', baseURL: 'https://relay.example/v1', model: 'image' }],
    })
    expect(form.driverNames()).toEqual(['MetaonticAI', '火山引擎'])
    expect(form.defaultDrivers()).toEqual([true, false])
  })

  it('restores the saved cloud timeout when the host rejects the write', async () => {
    const form = formHarness('zh', { cloudTimeoutMs: 240_000 })
    const label = '云端生成超时（秒）'
    form.setSetting.mockRejectedValueOnce(new Error('timeout-write-rejected'))
    form.settingInput(label).props.onChange({ target: { value: '300' } })
    form.settingInput(label).props.onBlur()
    await vi.waitFor(() => expect(form.cardText()).toContain('timeout-write-rejected'))
    expect(form.settingInput(label).props.value).toBe(240)
  })

  it.each(['', '4', '3601', '5.5'].flatMap(value =>
    [undefined, 240_000].map(cloudTimeoutMs => ({ value, cloudTimeoutMs })),
  ))('restores the saved cloud timeout on blur for invalid input "$value" ($cloudTimeoutMs)', ({ value, cloudTimeoutMs }) => {
    const form = formHarness('zh', { cloudTimeoutMs })
    const label = '云端生成超时（秒）'
    form.settingInput(label).props.onChange({ target: { value } })
    form.settingInput(label).props.onBlur()
    expect(form.settingInput(label).props.value).toBe((cloudTimeoutMs ?? 150_000) / 1000)
    expect(form.setSetting).not.toHaveBeenCalled()
  })

  it.each(['zh', 'en'])('saves and reopens the tldraw license key in %s', async lang => {
    const form = formHarness(lang)
    const label = lang === 'zh' ? 'tldraw License Key' : 'tldraw license key'
    expect(form.settingInput(label).props.value).toBe('')
    form.settingInput(label).props.onChange({ target: { value: '  tldraw-abc123  ' } })
    form.settingInput(label).props.onBlur()
    await vi.waitFor(() => expect(form.setSetting).toHaveBeenCalledWith('tldrawLicenseKey', 'tldraw-abc123'))
    hooks.values = []
    expect(form.settingInput(label).props.value).toBe('tldraw-abc123')
    expect(form.cardText()).toContain(lang === 'zh' ? '约 5 秒后停止渲染' : 'stops rendering after about five seconds')
  })

  it('restores the saved tldraw license key when the host rejects the write', async () => {
    const form = formHarness('zh', { tldrawLicenseKey: 'tldraw-saved' })
    form.setSetting.mockRejectedValueOnce(new Error('license-write-rejected'))
    form.settingInput('tldraw License Key').props.onChange({ target: { value: 'tldraw-other' } })
    form.settingInput('tldraw License Key').props.onBlur()
    await vi.waitFor(() => expect(form.cardText()).toContain('license-write-rejected'))
    expect(form.settingInput('tldraw License Key').props.value).toBe('tldraw-saved')
  })

  it('keeps a newer tldraw license draft when a stale snapshot and save land later', async () => {
    const form = formHarness('zh', { tldrawLicenseKey: 'tldraw-old' })
    let resolveSave!: (value: boolean | void) => void
    form.setSetting.mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve }))
    const label = 'tldraw License Key'
    form.settingInput(label).props.onChange({ target: { value: 'tldraw-a' } })
    form.settingInput(label).props.onBlur()
    expect(form.setSetting).toHaveBeenCalledWith('tldrawLicenseKey', 'tldraw-a')
    // The user keeps typing while the first write is still in flight.
    form.settingInput(label).props.onChange({ target: { value: 'tldraw-b' } })
    // A host snapshot carrying the older submitted value must not win.
    form.hostSet('tldrawLicenseKey', 'tldraw-a')
    form.syncScope()
    expect(form.settingInput(label).props.value).toBe('tldraw-b')
    resolveSave(true)
    await vi.waitFor(() => expect(form.cardText()).toContain('已保存'))
    expect(form.settingInput(label).props.value).toBe('tldraw-b')
  })

  it('keeps a newer tldraw license draft when the earlier save fails', async () => {
    const form = formHarness('zh', { tldrawLicenseKey: 'tldraw-old' })
    let rejectSave!: (error: Error) => void
    form.setSetting.mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject }))
    const label = 'tldraw License Key'
    form.settingInput(label).props.onChange({ target: { value: 'tldraw-a' } })
    form.settingInput(label).props.onBlur()
    form.settingInput(label).props.onChange({ target: { value: 'tldraw-b' } })
    rejectSave(new Error('license-write-rejected'))
    await vi.waitFor(() => expect(form.cardText()).toContain('license-write-rejected'))
    expect(form.settingInput(label).props.value).toBe('tldraw-b')
  })

  it('lets the newest of two in-flight tldraw license saves win', async () => {
    const form = formHarness('zh', { tldrawLicenseKey: 'tldraw-old' })
    const resolvers: Array<(value: boolean | void) => void> = []
    form.setSetting.mockImplementation((_field: string, _value: unknown) => new Promise(resolve => { resolvers.push(resolve) }))
    const label = 'tldraw License Key'
    form.settingInput(label).props.onChange({ target: { value: 'tldraw-a' } })
    form.settingInput(label).props.onBlur()
    form.settingInput(label).props.onChange({ target: { value: 'tldraw-b' } })
    form.settingInput(label).props.onBlur()
    expect(form.setSetting).toHaveBeenNthCalledWith(1, 'tldrawLicenseKey', 'tldraw-a')
    expect(form.setSetting).toHaveBeenNthCalledWith(2, 'tldrawLicenseKey', 'tldraw-b')
    resolvers[0]!(true)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(form.settingInput(label).props.value).toBe('tldraw-b')
    resolvers[1]!(true)
    await vi.waitFor(() => expect(form.cardText()).toContain('已保存'))
    expect(form.settingInput(label).props.value).toBe('tldraw-b')
  })

  it('adopts an external tldraw license change while the draft is untouched', () => {
    const form = formHarness('zh', { tldrawLicenseKey: 'tldraw-a' })
    const label = 'tldraw License Key'
    expect(form.settingInput(label).props.value).toBe('tldraw-a')
    form.hostSet('tldrawLicenseKey', 'tldraw-b')
    form.syncScope()
    expect(form.settingInput(label).props.value).toBe('tldraw-b')
  })

  it('writes a tldraw license key once when Enter is followed by blur', async () => {
    const form = formHarness('zh')
    const label = 'tldraw License Key'
    form.settingInput(label).props.onChange({ target: { value: 'tldraw-abc123' } })
    form.settingInput(label).props.onKeyDown({ key: 'Enter' })
    form.settingInput(label).props.onBlur()
    await vi.waitFor(() => expect(form.setSetting).toHaveBeenCalledTimes(1))
    expect(form.setSetting).toHaveBeenCalledWith('tldrawLicenseKey', 'tldraw-abc123')
  })

  it.each(['zh', 'en'])('saves, reopens and clears the separate edit model with the SiliconFlow format in %s', async lang => {
    const form = formHarness(lang, { openaiCompatBaseURL: 'https://relay.example/v1', openaiCompatModel: 'generation-model' })
    const modelLabel = lang === 'zh' ? '图生图模型' : 'Editing model'
    const formatLabel = lang === 'zh' ? '图生图请求形态' : 'Edit request format'
    form.field(modelLabel, ' Qwen/Qwen-Image-Edit ')
    form.field(formatLabel, 'siliconflowJson')
    form.save()
    await vi.waitFor(() => expect(form.setSetting).toHaveBeenCalledWith('openaiCompatEditFormat', 'siliconflowJson'))
    expect(form.setSetting).toHaveBeenCalledWith('openaiCompatEditModel', 'Qwen/Qwen-Image-Edit')
    expect(form.setSetting).toHaveBeenCalledWith('openaiCompatModel', 'generation-model')
    hooks.values = []
    form.expand()
    expect(form.rowText()).toContain(lang === 'zh' ? '编辑尺寸由参考图决定' : 'Edit dimensions follow the reference')
    form.field(modelLabel, '')
    form.save()
    await vi.waitFor(() => expect(form.setSetting).toHaveBeenCalledWith('openaiCompatEditModel', ''))
  })

  it('automatically recognizes the official SiliconFlow endpoint while keeping reference instructions visible', () => {
    const form = formHarness('zh', { openaiCompatBaseURL: 'https://api.siliconflow.cn/v1', openaiCompatModel: 'Qwen/Qwen-Image', openaiCompatEditModel: 'Qwen/Qwen-Image-Edit-2509' })
    expect(form.rowText()).toContain('自动：官方接口 JSON 格式')
    expect(form.rowText()).toContain('Edit-2509 最多三张')
    expect(form.rowText()).toContain('附加 JSON 字段')
  })



  it.each([
    { openaiCompatBaseURL: 'https://token.sensenova.cn/v1', openaiCompatModel: 'sensenova-u1.5-lite' },
    { openaiCompatBaseURL: 'https://workspace-123.cn-beijing.maas.aliyuncs.com/compatible-mode/v1', openaiCompatModel: 'qwen-image-3.0' },
  ])('exposes JSON edit fields for a recognized official endpoint without a manual format switch', async config => {
    const form = formHarness('zh', config)
    expect(form.rowText()).toContain('自动：官方接口 JSON 格式')
    form.field('附加 JSON 字段', '{"watermark":false,"prompt_extend":false}')
    form.save()
    await vi.waitFor(() => expect(form.setSetting).toHaveBeenCalledWith('openaiCompatEditExtra', { watermark: false, prompt_extend: false }))
  })
  it('saves independent resolution, quality and generation JSON fields', async () => {
    const form = formHarness()
    form.field('自定义分辨率表', '{"16:9":{"2K":"2048x1152"}}')
    form.field('默认生成质量', ' high ')
    form.field('可选生成质量', 'low, high, high')
    form.field('文生图附加字段', '{"watermark":false,"prompt_extend":false}')
    form.save()
    await vi.waitFor(() => expect(form.setSetting).toHaveBeenCalledWith('openaiCompatExtraBody', { watermark: false, prompt_extend: false }))
    expect(form.setSetting).toHaveBeenCalledWith('openaiCompatSizes', { '16:9': { '2K': '2048x1152' } })
    expect(form.setSetting).toHaveBeenCalledWith('openaiCompatQuality', 'high')
    expect(form.setSetting).toHaveBeenCalledWith('openaiCompatQualityOptions', ['low', 'high'])
  })
  it.each(['[]', '{broken'])('rejects invalid generation JSON %s before any settings or key write', async invalid => {
    const form = formHarness()
    form.typeKey('test-draft')
    form.field('文生图附加字段', invalid)
    form.save()
    await vi.waitFor(() => expect(form.rowText()).toContain('合法的 JSON 对象'))
    expect(form.setSetting).not.toHaveBeenCalled()
    expect(form.setKey).not.toHaveBeenCalled()
  })
  it.each(['拉取模型', '测试连接'])('asks to save before %s without sending a request or storing the draft', async action => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => ({ ok: true, json: async (): Promise<Record<string, unknown>> => ({ ok: false, reason: 'missing-key' }) }))
    vi.stubGlobal('fetch', fetch)
    const form = formHarness()
    form.typeKey('  sk-draft  ')
    form.click(action)
    await vi.waitFor(() => expect(form.rowText()).toContain('请先保存 API Key'))
    expect(fetch).not.toHaveBeenCalled()
    expect(form.setKey).not.toHaveBeenCalled()
    expect(form.keyValue()).toBe('  sk-draft  ')
  })

  it('also blocks probing a replacement key when a previous key was saved', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const form = formHarness('en')
    form.typeKey('sk-old')
    form.save()
    await vi.waitFor(() => expect(form.keyValue()).toBe(''))
    form.typeKey('sk-replacement')
    form.click('Test connection')
    expect(form.rowText()).toContain('Save the API key first')
    expect(fetch).not.toHaveBeenCalled()
    expect(form.setKey).toHaveBeenCalledTimes(1)
  })

  it('clears old model and connection errors after saving, then allows model fetching', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => ({ ok: true, json: async (): Promise<Record<string, unknown>> => ({ ok: false, reason: 'missing-key' }) }))
    vi.stubGlobal('fetch', fetch)
    const form = formHarness()
    form.click('拉取模型')
    await vi.waitFor(() => expect(form.rowText()).toContain('Key 未配置'))
    form.click('测试连接')
    await vi.waitFor(() => expect(form.rowText().match(/Key 未配置/g)).toHaveLength(2))
    form.typeKey('  sk-saved  ')
    form.save()
    await vi.waitFor(() => expect(form.rowText()).toContain('已保存'))
    expect(form.setKey).toHaveBeenCalledWith('DSH_METAONTIC_AI_API_KEY', 'sk-saved')
    expect(form.keyValue()).toBe('')
    expect(form.rowText()).not.toContain('Key 未配置')
    fetch.mockResolvedValue({ ok: true, json: async () => ({ ok: true, models: ['gpt-image-1'] }) })
    form.click('拉取模型')
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
    expect(JSON.parse(fetch.mock.calls[2]![1].body as string)).toEqual({ provider: 'openai-compat', action: 'models' })
  })

  it.each(['拉取模型', '测试连接'])('disables saving until the outstanding %s request finishes', async action => {
    let finish!: (response: Response) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { finish = resolve })))
    const form = formHarness()
    form.click(action)
    expect(form.disabled('保存')).toBe(true)
    finish(new Response(JSON.stringify({ ok: false, reason: 'missing-key' })))
    await vi.waitFor(() => expect(form.disabled('保存')).toBe(false))
  })

  it('disables model fetching and probing while the key is being saved', async () => {
    const form = formHarness()
    let finish!: () => void
    form.setSetting.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
    form.typeKey('sk-draft')
    form.save()
    expect(form.disabled('拉取模型')).toBe(true)
    expect(form.disabled('测试连接')).toBe(true)
    finish()
    await vi.waitFor(() => expect(form.disabled('测试连接')).toBe(false))
    expect(form.disabled('拉取模型')).toBe(false)
  })

  it('preserves the draft and earlier model error when saving fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: false, reason: 'missing-key' }) })))
    const form = formHarness()
    form.click('拉取模型')
    await vi.waitFor(() => expect(form.rowText()).toContain('Key 未配置'))
    form.typeKey('sk-draft')
    form.setSetting.mockRejectedValueOnce(new Error('Settings unavailable'))
    form.save()
    await vi.waitFor(() => expect(form.rowText()).toContain('Settings unavailable'))
    expect(form.rowText()).toContain('Key 未配置')
    expect(form.keyValue()).toBe('sk-draft')
    expect(form.setKey).not.toHaveBeenCalled()
  })
})

describe('settings card host state', () => {
  it('shows the entire fetched catalog in both selects without changing the default', async () => {
    const models = Array.from({ length: 120 }, (_, i) => 'vendor/image-' + i)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true, models: [...models, models[0]] })))
    const form = formHarness('zh', { openaiCompatBaseURL: METAONTIC_AI_BASE_URL }, 'openai-compat')
    form.click('拉取模型')
    await vi.waitFor(() => expect(form.rowText()).toContain('找到 120 个'))
    for (const label of ['默认模型', '图生图模型']) {
      const field = elements(form.row()).find(e => e.type === 'label' && text(e).startsWith(label))!
      const select = elements(field).find(e => e.type === 'select')!
      const ids = elements(select).filter(e => e.type === 'option').map(e => e.props.value).filter(Boolean)
      expect(ids).toEqual([...models, ...SEEDREAM_MODELS])
      expect(select.props.value).toBe(label === '默认模型' ? SEEDREAM_MODELS[0] : '')
    }
    form.field('默认模型', models[119]!)
    form.field('图生图模型', models[118]!)
    form.save()
    await vi.waitFor(() => expect(form.setSetting).toHaveBeenCalledWith('openaiCompatEditModel', models[118]))
    expect(form.setSetting).toHaveBeenCalledWith('openaiCompatModel', models[119])
  })

  it('offers both Seedream models and a default model for a fresh MetaonticAI row', async () => {
    const form = formHarness('zh', {}, 'openai-compat')
    const dropdown = elements(form.row()).find(element => element.type === 'select' && element.props.value === SEEDREAM_MODELS[0])
    expect(dropdown).toBeDefined()
    expect(elements(dropdown!.props.children).flatMap(option => option.type === 'option' ? [option.props.value] : []))
      .toEqual(SEEDREAM_MODELS)
    const modelField = elements(form.row()).find(element => element.type === 'label' && text(element).startsWith('默认模型'))!
    expect(elements(modelField).find(element => element.type === 'select')!.props.value).toBe(SEEDREAM_MODELS[0])
    expect(form.rowText()).toContain('工作台可选模型')
    form.save()
    await vi.waitFor(() => expect(form.setSetting).toHaveBeenCalledWith('openaiCompatModels', SEEDREAM_MODELS))
    expect(form.setSetting).toHaveBeenCalledWith('openaiCompatModel', SEEDREAM_MODELS[0])
    expect(form.setSetting).toHaveBeenCalledWith('openaiCompatBaseURL', METAONTIC_AI_BASE_URL)
  })

  it('rejects an empty MetaonticAI model before writing any settings', async () => {
    const form = formHarness('zh', {})
    form.field('默认模型', '')
    form.save()
    await vi.waitFor(() => expect(form.rowText()).toContain('请选择生图模型'))
    expect(form.setSetting).not.toHaveBeenCalled()
  })

  it('offers both supported Seedream models in the settings dropdown', () => {
    const form = formHarness('zh', { seedreamModel: SEEDREAM_MODELS[0] }, 'seedream')
    const dropdown = elements(form.row()).find(element => element.type === 'select' && element.props.value === SEEDREAM_MODELS[0])
    expect(dropdown).toBeDefined()
    expect(elements(dropdown!.props.children).flatMap(option => option.type === 'option' ? [option.props.value] : []))
      .toEqual(SEEDREAM_MODELS)
  })

  it('reads a form that became ready between render and subscription instead of staying disabled', () => {
    const state = { writable: true, status: 'loading' as 'loading' | 'ready', mode: 'host' as const }
    const form = formHarness('en', {}, 'openai-compat', state)
    expect(form.disabled('Save')).toBe(true)
    state.status = 'ready'
    form.syncScope()
    expect(form.disabled('Save')).toBe(false)
    expect(form.cardText()).not.toContain('Settings are loading')
  })
  it('explains remote memory mode instead of telling users to edit a profile file', () => {
    const form = formHarness('zh', {}, 'openai-compat', { writable: false, status: 'unavailable', mode: 'memory' })
    expect(form.cardText()).toContain('当前连接不支持保存到宿主')
    expect(form.cardText()).not.toContain('设置由配置文件提供')
    expect(form.disabled('保存')).toBe(true)
  })

  it('blocks writes while the real host form is loading even when writable is true', async () => {
    const form = formHarness('en', {}, 'openai-compat', { writable: true, status: 'loading', mode: 'host' })
    expect(form.cardText()).toContain('Settings are loading')
    expect(form.disabled('Save')).toBe(true)
    form.save()
    await vi.waitFor(() => expect(form.rowText()).toContain('Settings are loading'))
    expect(form.setSetting).not.toHaveBeenCalled()
    expect(form.setKey).not.toHaveBeenCalled()
  })

  it('explains an unavailable namespace and refuses writes without claiming success', async () => {
    const form = formHarness('zh', {}, 'openai-compat', { writable: true, status: 'unavailable', mode: 'host' })
    expect(form.cardText()).toContain('宿主尚未提供MetaOntic智能绘图设置')
    expect(form.disabled('保存')).toBe(true)
    form.save()
    await vi.waitFor(() => expect(form.rowText()).toContain('宿主尚未提供MetaOntic智能绘图设置'))
    expect(form.setSetting).not.toHaveBeenCalled()
  })

  it('keeps an actual read-only document distinct from unavailable services', () => {
    const form = formHarness('zh', {}, 'openai-compat', { writable: false, status: 'ready', mode: 'host' })
    expect(form.cardText()).toContain('设置由配置文件提供')
    expect(form.cardText()).not.toContain('宿主尚未提供MetaOntic智能绘图设置')
    expect(form.disabled('保存')).toBe(true)
  })
})

describe('settings card endpoint actions', () => {
  it.each(['拉取模型', '测试连接'])('asks to save a newly entered relay address before %s', async action => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ ok: false, reason: 'error', message: 'Base URL is not configured' }) }))
    vi.stubGlobal('fetch', fetch)
    const form = formHarness('zh', {})
    form.typeURL('https://relay.example/v1')
    form.click(action)
    expect(form.rowText()).toContain('接口地址尚未保存，请先点击保存')
    expect(fetch).not.toHaveBeenCalled()
    expect(form.setSetting).not.toHaveBeenCalled()
  })

  it.each(['拉取模型', '测试连接'])('asks for an address when the default is cleared before %s', action => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const form = formHarness('zh', {})
    form.typeURL('')
    form.click(action)
    expect(form.rowText()).toContain('请填写接口地址并保存')
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['拉取模型', '测试连接'])('allows %s after the edited address is saved', async action => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, models: ['gpt-image-1'] }) }))
    vi.stubGlobal('fetch', fetch)
    const form = formHarness()
    form.typeURL('https://replacement.example/v1')
    form.click(action)
    expect(fetch).not.toHaveBeenCalled()
    form.save()
    await vi.waitFor(() => expect(form.rowText()).toContain('已保存'))
    expect(form.setSetting).toHaveBeenCalledWith('openaiCompatBaseURL', 'https://replacement.example/v1')
    form.click(action)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  })

  it('keeps blocking requests when the address write is refused', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const form = formHarness()
    form.typeURL('https://replacement.example/v1')
    form.setSetting.mockImplementationOnce(async () => {}).mockResolvedValueOnce(false)
    form.save()
    await vi.waitFor(() => expect(form.rowText()).toContain('设置未能保存'))
    form.click('拉取模型')
    expect(form.rowText()).toContain('接口地址尚未保存，请先点击保存')
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['拉取模型', '测试连接'])('localizes a missing saved address returned by the host during %s', async action => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: false, reason: 'error', message: 'Base URL is not configured' }) })))
    const form = formHarness()
    form.click(action)
    await vi.waitFor(() => expect(form.rowText()).toContain('未读取到已保存的接口地址，请保存后重试'))
    expect(form.rowText()).not.toContain('Base URL is not configured')
  })

})
