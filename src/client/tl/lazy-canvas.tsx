import { Component, lazy, Suspense, type ComponentProps } from 'react'

type CanvasModule = typeof import('./studio-tl-canvas.js')
let loaded: CanvasModule | undefined

// Gallery actions must never initialize the editor just to check for a mount.
export const clearStudioTlCanvases = () => loaded?.clearStudioTlCanvases() ?? false
export const deselectStudioTlCanvases = () => loaded?.deselectStudioTlCanvases() ?? false

const Canvas = lazy(async () => {
  loaded = await import('./studio-tl-canvas.js')
  return { default: loaded.StudioTlCanvas }
})

type Props = ComponentProps<typeof Canvas> & { loadingLabel: string }

export class StudioTlCanvas extends Component<Props, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    const { loadingLabel, ...props } = this.props
    if (this.state.failed) return <div role="alert">{props.lang === 'zh'
      ? '画布加载失败。请切回预览，或重新加载插件。'
      : 'Canvas unavailable. Switch to preview or reload the plugin.'}</div>
    return <Suspense fallback={<div role="status">{loadingLabel}</div>}>
      <Canvas {...props} />
    </Suspense>
  }
}
