import * as FileSystem from 'expo-file-system/legacy'

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function toBase64(bytes: Uint8Array): string {
  const chunks: string[] = []
  let encoded = ''
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index]
    const second = bytes[index + 1]
    const third = bytes[index + 2]
    const value = (first << 16) | ((second ?? 0) << 8) | (third ?? 0)
    encoded += BASE64[(value >> 18) & 63]
    encoded += BASE64[(value >> 12) & 63]
    encoded += second === undefined ? '=' : BASE64[(value >> 6) & 63]
    encoded += third === undefined ? '=' : BASE64[value & 63]
    if (encoded.length >= 8192) {
      chunks.push(encoded)
      encoded = ''
    }
  }
  chunks.push(encoded)
  return chunks.join('')
}

export async function downloadAuthenticatedFile(
  url: string,
  token: string,
  destination: string,
  accept: string,
): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60_000)
  let response: Response
  try {
    response = await fetch(url, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}`, Accept: accept },
    })
  } catch (error) {
    throw new Error(error instanceof Error && error.name === 'AbortError'
      ? 'The file download timed out. Please try again.'
      : 'The file could not be downloaded. Check your connection and try again.')
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    const message = typeof body === 'object' && body !== null && 'message' in body && typeof body.message === 'string'
      ? body.message
      : 'The requested file could not be downloaded.'
    throw new Error(message)
  }

  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length === 0) throw new Error('The downloaded file was empty.')
  await FileSystem.writeAsStringAsync(destination, toBase64(bytes), {
    encoding: FileSystem.EncodingType.Base64,
  })
  return destination
}
