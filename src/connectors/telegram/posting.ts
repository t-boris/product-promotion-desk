// How a post is given to Telegram: words alone, one picture or video with a caption, or an album.
import type { HttpFile, PublishRequest } from '../../core/ports'
import { isVideoMime, type Attachment } from '../../shared/types'
import type { TelegramAnswer, TelegramApi, TgMessage } from './api'

export const TEXT_LIMIT = 4_096
const CAPTION_LIMIT = 1_024
const ALBUM_LIMIT = 10

/** Why Telegram would not take this as one post; null when it would. */
export function unfitToPost(files: Attachment[], words: string): string | null {
  const length = [...words].length
  if (files.length === 0) {
    if (!words) return 'The post is empty. Nothing was sent.'
    return length > TEXT_LIMIT ? `Telegram takes at most ${TEXT_LIMIT} characters in a message. Nothing was sent.` : null
  }
  if (length > CAPTION_LIMIT) return `Telegram takes at most ${CAPTION_LIMIT} characters with a picture or a video. Nothing was sent.`
  if (files.length > ALBUM_LIMIT) return `Telegram takes at most ${ALBUM_LIMIT} pictures or videos in one post. Nothing was sent.`
  return null
}

const partOf = (file: { path: string; name: string; mime: string }): HttpFile => ({ path: file.path, name: file.name, mime: file.mime })

/** Sends the post in the form its files ask for. An album is answered with a message for each of its files. */
export function sendPost(api: TelegramApi, chatId: string, request: PublishRequest, words: string): Promise<TelegramAnswer<TgMessage | TgMessage[]>> {
  const [first] = request.attachments
  if (!first) return api.call<TgMessage>('sendMessage', { chat_id: chatId, text: words })
  const caption: Record<string, string> = words ? { caption: words } : {}
  if (request.attachments.length > 1) return sendAlbum(api, chatId, request.attachments, caption)
  if (!isVideoMime(first.mime)) return api.upload<TgMessage>('sendPhoto', { chat_id: chatId, ...caption, photo: partOf(first) })
  // The cover the owner chose for the video goes with it as a picture (`cover` of sendVideo); with none, Telegram shows the first frame.
  const cover: Record<string, HttpFile> = request.videoCover ? { cover: partOf(request.videoCover.picture) } : {}
  return api.upload<TgMessage>('sendVideo', { chat_id: chatId, ...caption, video: partOf(first), ...cover })
}

/** The words of an album stand under its first file. */
function sendAlbum(api: TelegramApi, chatId: string, files: Attachment[], caption: Record<string, string>): Promise<TelegramAnswer<TgMessage[]>> {
  const form: Record<string, string | HttpFile> = { chat_id: chatId }
  const media = files.map((file, index) => {
    form[`file${index}`] = partOf(file)
    return { type: isVideoMime(file.mime) ? 'video' : 'photo', media: `attach://file${index}`, ...(index === 0 ? caption : {}) }
  })
  form.media = JSON.stringify(media)
  return api.upload<TgMessage[]>('sendMediaGroup', form)
}
