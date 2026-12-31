// The blocks of an SSE body, for the recorders (the app reads its streams with @dragonhound/argus-cortex/sse).

/**
 * Each event block of `body` as its lines joined by `\n`. A `\r` that ends a chunk is held until the next one: it
 * may be half of a `\r\n`, and normalised on its own it would make a blank line that splits the event in two.
 * @param {AsyncIterable<Uint8Array>} body
 */
export async function* sseBlocks(body) {
  const decoder = new TextDecoder();
  let buffer = "";
  const take = () => {
    const held = buffer.endsWith("\r") ? "\r" : "";
    const blocks = buffer.slice(0, buffer.length - held.length).replace(/\r\n?/g, "\n").split("\n\n");
    buffer = blocks.pop() + held;
    return blocks;
  };
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    yield* take();
  }
  buffer += decoder.decode();
  // At the end a held `\r` was a whole line ending. An unfinished block is dropped, as the SSE spec says.
  if (buffer.endsWith("\r")) buffer += "\n";
  yield* take();
}
