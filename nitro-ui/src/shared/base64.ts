// Hermes in NitroUI has no atob: bytes from a base64 string.
const CODE = new Uint8Array(128)
'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('').forEach((c, i) => { CODE[c.charCodeAt(0)] = i })

export function bytesOf(b64: string): Uint8Array {
  let n = (b64.length / 4) * 3
  if (b64.endsWith('==')) n -= 2
  else if (b64.endsWith('=')) n -= 1
  const out = new Uint8Array(n)
  for (let i = 0, o = 0; i < b64.length; i += 4) {
    const v = (CODE[b64.charCodeAt(i)] << 18) | (CODE[b64.charCodeAt(i + 1)] << 12) | (CODE[b64.charCodeAt(i + 2)] << 6) | CODE[b64.charCodeAt(i + 3)]
    if (o < n) out[o++] = v >> 16
    if (o < n) out[o++] = (v >> 8) & 255
    if (o < n) out[o++] = v & 255
  }
  return out
}
