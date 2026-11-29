// Guards for public API routes: who is calling, and how much they may send.

/**
 * The caller's IP for rate limiting, or null when it is unknown.
 *
 * nginx sets X-Real-IP to the connecting address. In X-Forwarded-For only the
 * last entry is added by our proxy, so that is the only one used. Unknown
 * callers must not share one bucket: it would act as a limit on everybody.
 *
 * If a proxy such as Cloudflare is ever put in front of nginx, set nginx's
 * real_ip first, or many customers will share the proxy's address.
 */
export function clientIp(request) {
    const ip = request.headers.get('x-real-ip')?.trim()
        || request.headers.get('x-forwarded-for')?.split(',').at(-1).trim()
        || null;
    if (!ip || !ip.includes(':') || ip.includes('.')) return ip;

    // One IPv6 customer normally has a whole /64, so count that, not each address.
    const [head, tail] = ip.toLowerCase().split('::');
    const left = head ? head.split(':') : [];
    const right = tail ? tail.split(':') : [];
    const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
    return [...left, ...Array(zeros).fill('0'), ...right].slice(0, 4)
        .map((part) => part.replace(/^0+(?=.)/, '')).join(':');
}

/**
 * True only for application/json, with or without a charset. Browsers let any
 * website post plain text or a form to ours, but not JSON unless we allow it.
 */
export function isJsonRequest(request) {
    const type = request.headers.get('content-type') ?? '';
    return /^application\/json\s*(?:;\s*charset=(?:[\w.:-]+|"[\w.:-]+")\s*)?$/i.test(type.trim());
}

/**
 * Read a JSON object from the request, stopping as soon as it is too big.
 * Content-Length is only an early exit: the bytes that arrive are counted too.
 * @returns {Promise<{ ok: true, body: object } | { ok: false, status: 400|413 }>}
 */
export async function readJsonObject(request, maxBytes) {
    if (Number(request.headers.get('content-length')) > maxBytes) return { ok: false, status: 413 };
    if (!request.body) return { ok: false, status: 400 };

    try {
        const reader = request.body.getReader();
        const decoder = new TextDecoder();
        let size = 0;
        let text = '';
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxBytes) {
                await reader.cancel().catch(() => {});
                return { ok: false, status: 413 };
            }
            text += decoder.decode(value, { stream: true });
        }
        const body = JSON.parse(text + decoder.decode());
        return body && typeof body === 'object' && !Array.isArray(body)
            ? { ok: true, body }
            : { ok: false, status: 400 };
    } catch {
        return { ok: false, status: 400 };
    }
}
