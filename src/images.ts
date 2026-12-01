import { extname } from 'node:path';

export const imageByteLimit = 25 * 1024 * 1024;

const imageTypes: Record<string, string> = {
    '.png': 'image/png',
    '.apng': 'image/apng',
    '.gif': 'image/gif',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.avif': 'image/avif',
    '.bmp': 'image/bmp',
    '.ico': 'image/x-icon'
};

interface ImageAsset {
    body: Buffer;
    contentType: string;
}

export type ReadLocalImage = (reference: string) => Promise<Uint8Array>;

function embeddedImage(reference: string): ImageAsset {
    const comma = reference.indexOf(',');
    const header = /^data:(image\/[\w.+-]+)((?:;[\w.+-]+(?:=[\w.+-]+)?)*)$/i.exec(reference.slice(0, comma));
    if (comma < 0 || !header) throw new Error('Unsupported embedded image');
    const payload = reference.slice(comma + 1);
    if (/;base64$/i.test(header[2])) {
        return { body: Buffer.from(decodeURIComponent(payload), 'base64'), contentType: header[1] };
    }
    // Percent escapes represent bytes, including values outside UTF-8.
    const bytes = Buffer.from(payload);
    let write = 0;
    for (let read = 0; read < bytes.length; read++) {
        if (bytes[read] === 37) {
            const hex = bytes.toString('ascii', read + 1, read + 3);
            if (/^[\da-f]{2}$/i.test(hex)) {
                bytes[write++] = parseInt(hex, 16);
                read += 2;
                continue;
            }
        }
        bytes[write++] = bytes[read];
    }
    return { body: bytes.subarray(0, write), contentType: header[1] };
}

async function readRemote(response: Response): Promise<Buffer> {
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return Buffer.concat(chunks, length);
            length += value.byteLength;
            if (length > imageByteLimit) throw new Error('Image exceeds the 25 MB limit');
            chunks.push(value);
        }
    } finally {
        await reader.cancel().catch(() => undefined);
    }
}

export async function loadImage(reference: string, remoteEnabled: boolean, readLocal: ReadLocalImage): Promise<ImageAsset> {
    let contentType: string;
    let body: Buffer;
    if (/^data:/i.test(reference)) {
        ({ contentType, body } = embeddedImage(reference));
    } else if (/^(https?:\/\/|\/\/)/i.test(reference)) {
        if (!remoteEnabled) throw new Error('Remote images are disabled');
        const url = new URL(reference.startsWith('//') ? `https:${reference}` : reference);
        const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
        contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
        if (!contentType.startsWith('image/')) {
            contentType = imageTypes[extname(new URL(response.url).pathname).toLowerCase()];
        }
        if (!contentType) {
            await response.body?.cancel();
            throw new Error('The URL did not return an image');
        }
        body = await readRemote(response);
    } else {
        const filename = decodeURIComponent(reference.split(/[?#]/)[0]);
        contentType = imageTypes[extname(filename).toLowerCase()] ?? 'application/octet-stream';
        body = Buffer.from(await readLocal(reference));
    }
    if (!body.length || body.length > imageByteLimit) throw new Error('Image is empty or exceeds the 25 MB limit');
    return { body, contentType };
}
