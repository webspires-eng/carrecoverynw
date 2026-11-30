// localStorage, or this page's memory when the browser blocks it.
const fallback = new Map();

export function storeGet(key) {
    if (fallback.has(key)) return fallback.get(key);
    try { return window.localStorage.getItem(key); } catch { return null; }
}

export function storeSet(key, value) {
    try {
        window.localStorage.setItem(key, value);
        fallback.delete(key);
    } catch {
        fallback.set(key, value);
    }
}

/** Another tab changed this key, so this page's own copy is out of date. */
export function storeChanged(key) {
    fallback.delete(key);
}

/** Every key that starts with `prefix`. */
export function storeKeys(prefix) {
    let saved = [];
    try { saved = Object.keys(window.localStorage); } catch { /* only this page's memory */ }
    return [...new Set([...fallback.keys(), ...saved])].filter((key) => key.startsWith(prefix));
}

export function storeRemove(key) {
    fallback.delete(key);
    try { window.localStorage.removeItem(key); } catch { /* nothing was stored */ }
}
