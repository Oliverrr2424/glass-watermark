// The iOS host supplies a system picker for file inputs and a PhotoKit writer.
// Browsers keep the regular file picker and download path.
const bridge = globalThis.webkit?.messageHandlers?.photos;
export const hasPhotos = Boolean(bridge);

export async function saveToPhotos(photo, movie) {
  const send = message => bridge.postMessage(message);
  await send({ action: 'begin', type: photo.type, live: Boolean(movie) });
  try {
    for (const blob of [photo, movie].filter(Boolean)) {
      // Bound temporary strings and allow the host to flush each chunk to disk.
      const size = 384 * 1024;
      for (let offset = 0; offset < blob.size; offset += size) {
        const chunk = blob.slice(offset, offset + size);
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(reader.error);
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.readAsDataURL(chunk);
        });
        await send({ action: 'write', movie: blob === movie, data });
      }
    }
    await send({ action: 'save' });
  } finally {
    await send({ action: 'clear' });
  }
}
