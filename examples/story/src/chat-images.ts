import type { FileUIPart } from "ai"

const imageTypes = ["image/jpeg", "image/png", "image/webp"]
const maxImageFileBytes = 10 * 1024 * 1024
const maxEncodedImageLength = 4 * Math.ceil((100 * 1024) / 3)
const jpegPrefix = "data:image/jpeg;base64,"

function isChatImage(part: FileUIPart) {
  const data = part.url.slice(jpegPrefix.length)
  return (
    part.mediaType === "image/jpeg" &&
    part.url.startsWith(jpegPrefix) &&
    data.startsWith("/9j/") &&
    data.length <= maxEncodedImageLength &&
    data.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(data)
  )
}

async function prepareChatImage(file: File): Promise<FileUIPart> {
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement("canvas")
    const context = canvas.getContext("2d", { alpha: false })
    if (!context) {
      throw new Error("Image processing is unavailable.")
    }
    for (const [size, quality] of [
      [1024, 0.85],
      [1024, 0.65],
      [768, 0.65],
      [512, 0.6],
    ]) {
      const scale = Math.min(1, size / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      context.fillStyle = "#fff"
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const part: FileUIPart = {
        type: "file",
        mediaType: "image/jpeg",
        filename: file.name.slice(0, 160),
        url: canvas.toDataURL("image/jpeg", quality),
      }
      if (isChatImage(part)) {
        return part
      }
    }
    throw new Error("The image could not be compressed.")
  } finally {
    image.close()
  }
}

export { imageTypes, isChatImage, maxImageFileBytes, prepareChatImage }
