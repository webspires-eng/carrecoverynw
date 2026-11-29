// This script used to bulk-submit pages to Google's Indexing API. It is off:
// Google only allows that API for JobPosting pages and livestream
// (BroadcastEvent) pages. See src/lib/googleIndexing.js.
console.error(
    'Nothing was sent. Google only allows its Indexing API for job posting and livestream pages, so this script is off. Use the sitemap instead.'
);
process.exit(1);
