import { describe, expect, it } from 'vitest'
import { cloudCapability } from '../src/capabilities.js'
import { SEEDREAM_MODELS, SEEDREAM_MODEL_OPTIONS, seedreamGeneratesTransparent, seedreamModelOptions } from '../src/shared.js'
import { studioProfile } from '../src/studio.js'

describe('current Seedream model choices', () => {
  it('exposes the two desktop-supported Seedream models in a stable order', () => {
    expect(SEEDREAM_MODEL_OPTIONS).toEqual([
      { value: 'doubao-seedream-5-0-pro-260628', label: 'Seedream 5.0 Pro' },
      { value: 'doubao-seedream-5-5-261028', label: 'Seedream 5.5' },
    ])
    expect(SEEDREAM_MODELS).toEqual(['doubao-seedream-5-0-pro-260628', 'doubao-seedream-5-5-261028'])
    expect(seedreamModelOptions()).toEqual(SEEDREAM_MODEL_OPTIONS)
    expect(studioProfile({}, 'seedream', true).modelOptions).toEqual(SEEDREAM_MODEL_OPTIONS)
  })

  it('keeps both models on the 1K/1.5K/2K capability table', () => {
    for (const model of SEEDREAM_MODELS) {
      const capability = cloudCapability('seedream', model)
      expect(capability.qualityOptions.map(option => option.value)).toEqual(['1K', '1.5K', '2K'])
      expect(capability.sizeFor?.('1:1', '1.5K')).toBe('1536x1536')
      expect(capability.sizeFor?.('16:9', '2K')).toBe('2816x1584')
    }
  })

  it('allows text-to-image transparency on Seedream 5.5 only', () => {
    expect(seedreamGeneratesTransparent('doubao-seedream-5-5-261028')).toBe(true)
    expect(seedreamGeneratesTransparent('doubao-seedream-5-0-pro-260628')).toBe(false)
  })
})
