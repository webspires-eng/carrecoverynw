/** Pages that must never load analytics or session recording. */
export function isPrivatePath(pathname) {
    return /^\/(admin|signin)(\/|$)/.test(pathname || '');
}
