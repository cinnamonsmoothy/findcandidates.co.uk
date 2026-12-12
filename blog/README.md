# SiteHoney blog adapter

Only this new `blog/` directory belongs to the portal integration. Existing website files are unchanged. Open `/blog/` directly; no navigation link has been added to existing pages.

`sitehoney.json` contains public Firebase configuration and the website ID. The adapter reads only the `published/{siteId}/posts` collection. Drafts remain private. It works on GitHub Pages and ordinary static hosting, without Node or a build step. Article URLs are `/blog/?article=slug`.

`purify.es.mjs` is the DOMPurify ES module, distributed under its included Apache-2.0 or MPL-2.0 license. Never remove content sanitisation or put private keys in this directory.

The first 100 published articles are retrieved, displayed nine at a time. Public traffic goes directly to Firebase's no-billing Spark project and images to ImageKit; visitors never call the paid upload service. If free quotas are exhausted, an unavailable message appears.

Titles, descriptions, canonical URLs and BlogPosting structured data are updated by JavaScript. This adapter requires JavaScript and does not provide server-rendered article HTML. For search engines that do not render JavaScript, add a static export/rebuild integration later. Publishing does not modify this repository or trigger GitHub Actions.
