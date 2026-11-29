// Area pages replaced by another page for the same place. This is the only
// list. next.config.ts (the redirects), area links, sitemaps and the admin
// checks all read it.
//
// To undo one: delete its line, rebuild and deploy, then open the old record at
// /admin/areas/<id>/edit and save it, which switches it back on. (The admin
// list only shows active areas.) Browsers may remember the redirect for a while.
//
// Keep this file free of imports: next.config.ts loads it outside the app,
// where the "@/" path does not work.

type AreaRedirect = { from: string; to: string; urlOnly?: boolean };

export const AREA_REDIRECTS: AreaRedirect[] = [
    { from: 'king-s-lynn', to: 'kings-lynn' },
    { from: 'hull', to: 'kingston-upon-hull' },
    { from: 'newcastle', to: 'newcastle-upon-tyne' },
    { from: 'newark', to: 'newark-on-trent' },
    // urlOnly: redirect the address, but drop links instead of moving them.
    // Pages naming "Kingston" mean villages near Cambridge and Falmer, and the
    // stored nearby links came from coordinates in Cambridgeshire.
    { from: 'kingston', to: 'kingston-upon-thames', urlOnly: true },
    { from: 'letchworth', to: 'letchworth-garden-city' },
    { from: 'royal-tunbridge-wells', to: 'tunbridge-wells' },
];

/** The old slugs, for database queries. */
export const REDIRECTED_AREA_SLUGS = AREA_REDIRECTS.map(({ from }) => from);

// Redirects ignore case, so this does too.
function findRedirect(slug: unknown): AreaRedirect | undefined {
    if (typeof slug !== 'string') return undefined;
    const wanted = slug.trim().toLowerCase();
    return AREA_REDIRECTS.find(({ from }) => from === wanted);
}

/** The slug to link to: the kept page for an old slug, or null for no link. */
export function currentAreaSlug(slug: string): string | null {
    const redirect = findRedirect(slug);
    if (!redirect) return slug;
    return redirect.urlOnly ? null : redirect.to;
}

/** A stored list of nearby slugs as shown: current slugs, no repeats, not the page itself. */
export function currentAreaSlugs(list: unknown, ownSlug: string): string[] {
    const slugs = (Array.isArray(list) ? list : [])
        .filter((slug) => typeof slug === 'string' && slug)
        .map(currentAreaSlug);
    return [...new Set(slugs)].filter((slug) => slug && slug !== ownSlug);
}

/** Why an area can't use this slug, or null if it can. */
export function areaRedirectError(slug: unknown): string | null {
    const redirect = findRedirect(slug);
    return redirect
        ? `/areas/${redirect.from} now redirects to /areas/${redirect.to}, so it can't be used for an active or new area. Edit the ${redirect.to} area instead.`
        : null;
}
