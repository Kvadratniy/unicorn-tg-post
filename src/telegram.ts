type TelegramApiPrimitive = string | number | boolean

type TelegramApiParams = Record<string, TelegramApiPrimitive | undefined>

type TelegramApiResult<T> =
  | { ok: true; result: T }
  | { ok: false; error_code: number; description: string }

type TelegramMessageResponse = {
  message_id: number
}

export type PostToTelegramChannelInput = {
  botToken: string
  chatId: string
  message: string
  imageUrl?: string
  linkUrl?: string
  parseMode?: 'HTML' | 'MarkdownV2'
  disableWebPagePreview?: boolean
}

export type PostToTelegramChannelResult = {
  messageId: number
  method: 'sendPhoto' | 'sendMessage'
  /** Set when sendPhoto failed and the post fell back to a text-only message. */
  imageError?: string
}

const TELEGRAM_API_BASE = 'https://api.telegram.org'
const MAX_TELEGRAM_MESSAGE_LENGTH = 4096
const MAX_TELEGRAM_CAPTION_LENGTH = 1024
// Telegram rejects photos larger than 10MB when uploaded as a multipart file.
const MAX_TELEGRAM_PHOTO_BYTES = 10 * 1024 * 1024

const clampText = (value: string, maxLength: number): string => {
  const normalized = value.trim()
  if (normalized.length <= maxLength) return normalized
  return `${normalized.slice(0, maxLength - 1)}…`
}

const buildPostText = (message: string, linkUrl?: string): string => {
  const trimmedMessage = message.trim()
  const trimmedLink = linkUrl?.trim()
  if (!trimmedLink) return trimmedMessage
  return `${trimmedMessage}\n\n${trimmedLink}`
}

const toSearchParams = (params: TelegramApiParams): URLSearchParams => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue
    search.set(key, String(value))
  }
  return search
}

const callTelegramApi = async <T>(
  botToken: string,
  method: string,
  params: TelegramApiParams,
): Promise<T> => {
  const endpoint = `${TELEGRAM_API_BASE}/bot${botToken}/${method}`
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: toSearchParams(params),
  })

  const payload = (await response.json()) as TelegramApiResult<T>
  if (payload.ok === false) {
    throw new Error(`[Telegram API] ${method} failed: ${payload.error_code} ${payload.description}`)
  }

  return payload.result
}

const sendMessage = async (
  botToken: string,
  chatId: string,
  text: string,
  parseMode?: PostToTelegramChannelInput['parseMode'],
  disableWebPagePreview = true,
): Promise<number> => {
  const result = await callTelegramApi<TelegramMessageResponse>(botToken, 'sendMessage', {
    chat_id: chatId,
    text: clampText(text, MAX_TELEGRAM_MESSAGE_LENGTH),
    parse_mode: parseMode,
    disable_web_page_preview: disableWebPagePreview,
  })
  return result.message_id
}

// Downloads the source image so it can be uploaded to Telegram as a file.
// Sending bytes (instead of a URL) sidesteps Telegram's "failed to get HTTP URL
// content" errors for hosts/content-types it refuses to fetch (e.g. .jfif served
// as application/octet-stream).
const fetchImageBlob = async (imageUrl: string): Promise<Blob> => {
  const response = await fetch(imageUrl)
  if (!response.ok) {
    throw new Error(`failed to download image: HTTP ${response.status}`)
  }

  const blob = await response.blob()
  if (blob.size === 0) throw new Error('downloaded image is empty')
  if (blob.size > MAX_TELEGRAM_PHOTO_BYTES) {
    throw new Error(`image too large for Telegram (${blob.size} bytes)`)
  }

  return blob
}

const sendPhotoMultipart = async (
  botToken: string,
  chatId: string,
  photo: Blob,
  caption: string,
  parseMode?: PostToTelegramChannelInput['parseMode'],
): Promise<number> => {
  const form = new FormData()
  form.set('chat_id', chatId)
  // Telegram detects the real image format from the bytes, so the filename here
  // is cosmetic; a generic .jpg avoids issues with odd source extensions.
  form.set('photo', photo, 'photo.jpg')
  if (caption) form.set('caption', caption)
  if (parseMode) form.set('parse_mode', parseMode)

  // Let fetch set the multipart boundary; do not send a Content-Type header.
  const response = await fetch(`${TELEGRAM_API_BASE}/bot${botToken}/sendPhoto`, {
    method: 'POST',
    body: form,
  })

  const payload = (await response.json()) as TelegramApiResult<TelegramMessageResponse>
  if (payload.ok === false) {
    throw new Error(`[Telegram API] sendPhoto failed: ${payload.error_code} ${payload.description}`)
  }

  return payload.result.message_id
}

export const postToTelegramChannel = async ({
  botToken,
  chatId,
  message,
  imageUrl,
  linkUrl,
  parseMode,
  disableWebPagePreview = true,
}: PostToTelegramChannelInput): Promise<PostToTelegramChannelResult> => {
  if (!botToken.trim()) throw new Error('Telegram bot token is required')
  if (!chatId.trim()) throw new Error('Telegram chatId is required')
  if (!message.trim()) throw new Error('Telegram message must not be empty')

  const trimmedChatId = chatId.trim()
  const text = buildPostText(message, linkUrl)
  const trimmedImageUrl = imageUrl?.trim()

  if (trimmedImageUrl) {
    try {
      const photo = await fetchImageBlob(trimmedImageUrl)
      const messageId = await sendPhotoMultipart(
        botToken,
        trimmedChatId,
        photo,
        clampText(text, MAX_TELEGRAM_CAPTION_LENGTH),
        parseMode,
      )
      return { messageId, method: 'sendPhoto' }
    } catch (error) {
      // A bad/oversized/unreachable image must not block the post. Fall back to
      // text-only and report the image failure to the caller.
      const imageError = error instanceof Error ? error.message : String(error)
      const messageId = await sendMessage(botToken, trimmedChatId, text, parseMode, disableWebPagePreview)
      return { messageId, method: 'sendMessage', imageError }
    }
  }

  const messageId = await sendMessage(botToken, trimmedChatId, text, parseMode, disableWebPagePreview)
  return { messageId, method: 'sendMessage' }
}
