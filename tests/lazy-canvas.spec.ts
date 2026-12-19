import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { clearStudioTlCanvases, deselectStudioTlCanvases, StudioTlCanvas } from '../src/client/tl/lazy-canvas.js'

const initialize = vi.hoisted(() => vi.fn())
vi.mock('../src/client/tl/studio-tl-canvas.js', () => {
  initialize()
  return { StudioTlCanvas: () => null }
})

describe('lazy canvas', () => {
  it('leaves the editor unloaded for gallery actions and starts it on first render', async () => {
    expect(clearStudioTlCanvases()).toBe(false)
    expect(deselectStudioTlCanvases()).toBe(false)
    expect(initialize).not.toHaveBeenCalled()
    const view = createElement(StudioTlCanvas, { lang: 'zh', loadingLabel: '正在加载画布' })
    expect(renderToStaticMarkup(view)).toContain('正在加载画布')
    await vi.waitFor(() => expect(initialize).toHaveBeenCalledOnce())
  })
})
