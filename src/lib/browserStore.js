// localStorage, or this page's memory when the browser blocks it.
const fallback = new Map();

export function storeGet(key) {
    if (fallback.has(key)) return fallback.get(key);
    try { return window.localStorage.getItem(key); } catch { return null; }
}

/** @returns {boolean} false if it's only in memory, so a reload will lose it */
export function storeSet(key, value) {
    try {
        window.localStorage.setItem(key, value);
        fallback.delete(key);
        return true;
    } catch {
        fallback.set(key, value);
        return false;
    }
}

/** Remove an old saved value, but keep this page's newer one. */
export function storeDropSaved(key) {
    try { window.localStorage.removeItem(key); } catch { /* nothing was stored */ }
}

/** Use the saved value, if there is one, instead of this page's own. */
export function storeUseSaved(key) {
    try {
        if (window.localStorage.getItem(key) !== null) fallback.delete(key);
    } catch { /* only this page's memory */ }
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
