import type { Vector } from './types'

export const vec = (x = 0, y?: number): Vector => globalThis.SkiaApi.Point(x, y ?? x)
