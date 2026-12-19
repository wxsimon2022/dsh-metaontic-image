import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { ImageProvider } from './shared.js'
import type { SavedOriginal } from './vault-store.js'

export interface GeneratedValue {
  /**
   * The stored raster attachment. Absent for an SVG result: the DSH
   * attachment layer only stores png/jpeg/webp/gif, so a vector result travels
   * as `svg` markup plus the saved .svg file instead.
   */
  attachment?: ImageAttachmentRef
  provider: ImageProvider
  channel?: string
  model: string
  output: string
  savedTo?: string
  saveError?: string
  /** Concrete workflow seed, exposed by the ComfyUI provider for provenance. */
  seed?: number
  /** Frame facts read from an animated GIF result; absent for still images. */
  animation?: { frames: number; frameDurationMs: number; durationMs: number }
  /** Raw GIF bytes kept in the vault when the attachment layer normalized the animation away. */
  original?: SavedOriginal
  /** Full SVG markup returned by `output_format: 'svg'`; the raster attachment is absent. */
  svg?: string
  /** Byte length of the returned SVG document. */
  svgBytes?: number
  /** Something the model should tell the user, such as a size the workflow could not apply. */
  notice?: string
}

/** Output schema node for GeneratedValue.animation; every object node must state additionalProperties. */
export const animationSchema = { type: 'object', additionalProperties: false, properties: { frames: { type: 'integer', required: true }, frameDurationMs: { type: 'integer', required: true }, durationMs: { type: 'integer', required: true } } } as const
/** Output schema node for GeneratedValue.original, the same shape the gallery stores for imports. */
export const originalSchema = { type: 'object', additionalProperties: false, properties: { key: { type: 'string', required: true }, bytes: { type: 'integer', required: true }, mediaType: { type: 'string', required: true } } } as const


export function imageOutput(verb: 'Generated' | 'Edited') {
  return {
    schema: {
      type: 'object', additionalProperties: false, properties: {
        attachment: { type: 'object', additionalProperties: false, properties: {
          attachmentId: { type: 'string', required: true }, mediaType: { type: 'string', required: true }, bytes: { type: 'integer', required: true }, width: { type: 'integer', required: true }, height: { type: 'integer', required: true }, name: { type: 'string' }, originalDimensions: { type: 'object', additionalProperties: false, properties: { width: { type: 'integer', required: true }, height: { type: 'integer', required: true } } },
        } },
        svg: { type: 'string' }, svgBytes: { type: 'integer' },
        provider: { type: 'string', required: true }, channel: { type: 'string' }, model: { type: 'string', required: true }, output: { type: 'string', required: true }, savedTo: { type: 'string' }, saveError: { type: 'string' }, seed: { type: 'integer' }, animation: animationSchema, original: originalSchema, notice: { type: 'string' },
      },
    },
    render: (args: unknown, value: GeneratedValue) => {
      if (value.svg !== undefined) return svgRender(verb, value)
      const saved = typeof value.savedTo === 'string' ? ` It was also saved to the workspace as ${value.savedTo}.` : typeof value.saveError === 'string' ? ` Saving it to the workspace failed: ${value.saveError}.` : ' It has no local file path.'
      const action = verb === 'Generated' ? 'It is already attached to the conversation.' : 'The edited image is attached to the conversation.'
      // The fixed sentence is a parsing contract for PTC dispatch cards
      // (image-result-node.ts); GIF facts are appended after it, never inside.
      return [
        { type: 'text' as const, text: `${verb} one image with ${value.provider}/${value.model} (${value.output}). Attachment ID: ${String(value.attachment?.attachmentId)}. ${action}${saved} Respond to the user without reading or searching for the image.${animationNotes(args, value)}${cardNote(value)}${originalNote(value)}${value.notice === undefined ? '' : ` ${value.notice}`}` },
        ...(value.attachment === undefined ? [] : [{ type: 'image' as const, attachment: value.attachment }]),
      ]
    },
    presentationMeta: (args: unknown, value: GeneratedValue) => ({
      kind: value.attachment === undefined ? 'dsh-image-gen-svg' : 'dsh-image-gen',
      ...(value.attachment === undefined ? {} : { attachment: attachmentMeta(value.attachment) }),
      // The card renders a vector result from its markup, since no attachment exists.
      ...(value.svg === undefined ? {} : { svg: value.svg }),
      provider: value.provider, model: value.model, output: value.output,
      ...(value.channel === undefined ? {} : { channel: value.channel }),
      ...(verb === 'Edited' ? { operation: 'edit' } : {}),
      ...(typeof value.savedTo === 'string' ? { savedTo: value.savedTo } : {}),
      ...(typeof value.seed === 'number' ? { seed: value.seed } : {}),
      ...(value.original === undefined ? {} : { original: { key: value.original.key, bytes: value.original.bytes, mediaType: value.original.mediaType } }),
      prompt: (args as { prompt: string }).prompt,
    }),
  } as const
}

/**
 * Rendered text for a vector result. The result card has no image to show
 * (DSH attachments are raster-only), so the markup itself rides along: the
 * model can quote it, write it to a file, or point at the saved path.
 */
function svgRender(verb: 'Generated' | 'Edited', value: GeneratedValue): { type: 'text'; text: string }[] {
  const saved = typeof value.savedTo === 'string' ? ` The .svg file is saved at ${value.savedTo}.` : typeof value.saveError === 'string' ? ` Saving the .svg file failed: ${value.saveError}.` : ''
  const head = `${verb} one SVG document with ${value.provider}/${value.model} (${value.output}).${saved} An SVG is a vector document, so the conversation card renders it directly from this markup instead of a bitmap attachment; the markup is below.${value.notice === undefined ? '' : ` ${value.notice}`}`
  return [{ type: 'text', text: head }, { type: 'text', text: value.svg ?? '' }]
}

/**
 * What the model needs to know about an animated result: that it is complete
 * (the attached preview may be a still first frame), and whether the provider
 * honoured the GIF parameters it was asked for.
 */
function animationNotes(args: unknown, value: GeneratedValue): string {
  const requested = (args ?? {}) as { output_format?: unknown; frame_count?: unknown; frame_duration_ms?: unknown }
  const animation = value.animation
  if (animation === undefined) {
    // The attachment type is the host's normalised copy, not what the provider sent, so it is not quoted here.
    return requested.output_format === 'gif' ? ' Requested a GIF, but the provider returned a still image (no animation frames); the model or relay may not support GIF output.' : ''
  }
  let notes = ` The image is an animated GIF: ${String(animation.frames)} frames × ${String(animation.frameDurationMs)} ms (${String(animation.durationMs / 1000)}s loop). It is complete; do not regenerate or redraw individual frames unless the user asks.`
  if (value.attachment?.mediaType !== 'image/gif') notes += ' The attached preview shows only its first frame.'
  const mismatches: string[] = []
  if (typeof requested.frame_count === 'number' && requested.frame_count !== animation.frames) mismatches.push(`Requested ${String(requested.frame_count)} frames but received ${String(animation.frames)}`)
  // GIF delays are stored in 10 ms ticks and the provider rounds to them, so
  // only a full tick of difference means the parameter was not honoured.
  if (typeof requested.frame_duration_ms === 'number' && Math.abs(requested.frame_duration_ms - animation.frameDurationMs) >= 10) mismatches.push(`Requested ${String(requested.frame_duration_ms)} ms per frame but received ${String(animation.frameDurationMs)} ms`)
  if (mismatches.length > 0) notes += ` ${mismatches.join('. ')}; the provider may have ignored the GIF parameters.`
  return notes
}

/**
 * The result card already shows the image and links its saved file; an embed
 * or a link in the reply shows the same result twice, and a ready-made embed
 * gets copied even when told not to. A GIF the card cannot play (no vault
 * copy, still attachment) is the exception: only an embed of the saved file
 * animates. Inside run_code the program receives the structured value, never
 * this text, so the text only serves direct calls.
 */
function cardNote(value: GeneratedValue): string {
  const animated = value.animation !== undefined
  if (animated && value.attachment?.mediaType !== 'image/gif' && value.original === undefined) {
    // Forward slashes keep a Windows path intact inside a Markdown link target.
    return typeof value.savedTo === 'string' ? ` To show the animation, embed the saved file in your reply with Markdown: ![animated GIF](<${value.savedTo.replace(/\\/g, '/')}>)` : ''
  }
  const saved = typeof value.savedTo === 'string' ? ' and where it was saved' : ''
  return ` The result card in the conversation already ${animated ? 'plays the animation' : 'shows the image'}${saved}; do not embed the image or link its file in your reply unless the user asks.`
}

/**
 * A run_code sub-call reaches the client only as this rendered text (no
 * presentationMeta), so the vault reference rides here in a fixed sentence the
 * PTC card parser reads (image-result-node.ts ORIGINAL_NOTE_PATTERN). Without
 * it a GIF made through run_code shows its still first frame only.
 */
function originalNote(value: GeneratedValue): string {
  const original = value.original
  return original === undefined ? '' : ` Original animation (for the result card only): vault ${original.key}, ${String(original.bytes)} bytes, ${original.mediaType}.`
}


function attachmentMeta(ref: ImageAttachmentRef) {
  return {
    attachmentId: String(ref.attachmentId), mediaType: ref.mediaType, bytes: ref.bytes, width: ref.width, height: ref.height,
    ...(ref.name === undefined ? {} : { name: ref.name }),
    ...(ref.originalDimensions === undefined ? {} : { originalDimensions: { width: ref.originalDimensions.width, height: ref.originalDimensions.height } }),
  }
}
