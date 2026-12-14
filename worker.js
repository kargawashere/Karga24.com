const SUPA = "https://rqoiwebhqpqbkkhmlehf.supabase.co";
const KEY = "sb_publishable_QtYIxL9HRhCnqII-bqEk5A_GlK2hrvo";
const SOCIAL_BOT = /facebookexternalhit|twitterbot|whatsapp|linkedinbot|slackbot|telegrambot|discordbot/i;

function esc(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function previewHtml(a, id) {
  const page = `https://karga24.com/yazi/${id}`;
  const title = esc(a.title + " · karga24");
  const desc = esc(a.meta_description || a.excerpt || "");
  const image = esc(a.cover_url || "https://karga24.com/logo.png");
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8">
<title>${title}</title>
<meta name="description" content="${desc}">
<meta property="og:type" content="article">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="${image}">
<meta property="og:url" content="${page}">
<meta name="twitter:card" content="summary_large_image">
</head><body><a href="${page}">${esc(a.title)}</a></body></html>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const ua = request.headers.get("user-agent") || "";

    if (url.pathname === "/sitemap.xml" || url.pathname === "/rss.xml") {
      const type = url.pathname === "/rss.xml" ? "rss" : "sitemap";
      return fetch(`${SUPA}/functions/v1/site-feeds?type=${type}`, {
        headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
      });
    }

    const match = url.pathname.match(/^\/yazi\/(\d+)\/?$/);
    if (match) {
      if (SOCIAL_BOT.test(ua)) {
        const res = await fetch(
          `${SUPA}/rest/v1/articles?id=eq.${match[1]}&published=eq.true&select=title,excerpt,meta_description,cover_url`,
          { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } }
        );
        const rows = await res.json();
        if (rows[0]) {
          return new Response(previewHtml(rows[0], match[1]), {
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
      }
      return env.ASSETS.fetch(new Request(new URL("/", url), request));
    }

    return env.ASSETS.fetch(request);
  },
};
