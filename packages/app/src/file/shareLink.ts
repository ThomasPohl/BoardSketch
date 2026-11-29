import {
  type BoardSketchFile,
  type FileError,
  type ParseResult,
  parseFile,
} from '@board-sketch/core';

/*
 * Share links: the whole file, compressed and base64url-encoded, in the URL
 * fragment (`#doc=…`). The fragment is never sent to the server, so nothing
 * is stored anywhere but in the link itself.
 */

export const SHARE_PARAM = 'doc';

/** Links longer than this may be cut off by chats, forums and mail clients. */
export const LONG_LINK = 8000;

/**
 * Largest decompressed size of a shared file. Deflate expands up to about
 * 1000:1, so a crafted link could otherwise grow to gigabytes before parsing.
 */
export const MAX_SHARED_BYTES = 5_000_000;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

async function pipe(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** Encodes a file for the URL fragment: compact JSON, deflate-raw, base64url. */
export async function encodeShare(file: BoardSketchFile): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(file));
  return toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
}

/** Decompresses to text, or returns `null` as soon as the output exceeds `limit` bytes. */
async function inflate(bytes: Uint8Array<ArrayBuffer>, limit: number): Promise<string | null> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  let chunk = await reader.read();
  while (!chunk.done) {
    size += chunk.value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(chunk.value, { stream: true });
    chunk = await reader.read();
  }
  return text + decoder.decode();
}

/** Decodes and validates a shared file like an opened one. */
export async function decodeShare(encoded: string, limit = MAX_SHARED_BYTES): Promise<ParseResult> {
  let text: string | null;
  try {
    text = await inflate(fromBase64Url(encoded), limit);
  } catch {
    const error: FileError = { kind: 'invalid-json' };
    return { ok: false, error };
  }
  return text === null ? { ok: false, error: { kind: 'too-large' } } : parseFile(text);
}

/** The full link: `base` without any fragment, plus `#doc=…`. */
export function shareUrl(base: string, encoded: string): string {
  return `${base.split('#')[0]}#${SHARE_PARAM}=${encoded}`;
}

/** The encoded document in a URL fragment such as `#doc=…`, if any. */
export function sharedFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const value = params.get(SHARE_PARAM);
  return value ? value : null;
}
