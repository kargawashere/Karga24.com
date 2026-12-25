# karga24

Dış politika ve uluslararası ilişkiler üzerine raporlar, makaleler ve analizler.

Kurucu: Berkan Yeşilesma

## Site nedir?

[karga24.com](https://karga24.com) tek dosyalık bir SPA olarak yayınlanır:
sitenin tamamı kökteki `index.html` içinde (satır içi CSS ve JavaScript ile)
yer alır. İçerik (yazılar, medya, panel verisi) **Supabase** backend'inden
okunur; yayın origin'i **GitHub Pages**'tir, özel alan adı kökteki `CNAME`
dosyasıyla tanımlanır ve DNS **Cloudflare** tarafındadır.

Sayfa bölümleri: Yazılar (`/yazilar`), Bülten (`/bulten`), Veri (`/veri`),
Harita (`/harita`), Podcast (`/podcast`) ve Hakkında (`/hakkinda`). Tek yazı
sayfası `/yazi/{id}` yolundadır. Yönetim paneli ("Stüdyo") `/panel/` altındadır.

## Yapı

| Dosya / klasör | Ne işe yarar |
|---|---|
| `index.html` | Sitenin tamamı: satır içi CSS + JavaScript, SPA rotaları ve Supabase istemcisi (`createClient`). SEO meta'ları (aşağıya bkz.), erişilebilirlik düzeltmeleri ve kart görseli lazy-loading'i de bu dosyadadır. |
| `panel/` | Stüdyo giriş/paneli. `index.html` (giriş ve MFA görünümü, `noindex`), `app.js` (Supabase Auth ile giriş, yazılar/medya/son dakika yönetimi) ve `style.css`. |
| `CNAME` | GitHub Pages özel alan adı: `karga24.com`. |
| `robots.txt` | Tüm botlara açık; `/panel/` ve `/admin.html` engelli. `Sitemap:` satırı `https://karga24.com/sitemap.xml` adresini gösterir. |
| `sitemap.xml` | Statik site haritası: sabit bölümler + yayınlanmış yazıların `/yazi/{id}` adresleri. Elle düzenlenmez; `generate-feeds.ps1` üretir (bkz. "Feed üretimi"). |
| `rss.xml` | Statik RSS feed'i. `sitemap.xml` ile aynı script tarafından üretilir. |
| `404.html` | GitHub Pages SPA geri dönüşü: bilinmeyen yollarda adresi `/?/...` biçimine çevirip `index.html`'in açılışı sırasında geri çözer. `noindex`. |
| `article.html` | Eski bağlantı uyumu: `?id=` parametresini `/yazi/{id}` yoluna yönlendirir. `noindex`. |
| `admin.html` | Eski bağlantı uyumu: `/panel` adresine yönlendirir. `noindex`. |
| `logo.png` | Ana logo (favicon ve varsayılan `og:image` / `twitter:image` görseli). |
| `logo-sm.png` | Küçük logo; başlıkta `fetchpriority="high"`, altbilgide `loading="lazy"` ile kullanılır. |
| `author.jpg` | Yazar kartı görseli (lazy yüklenir). |
| `worker.js` | **Eski** Cloudflare Worker denemesi (repo kökündeki `wrangler.toml` bugün bunu gösterir). Asset binding'li eski tasarım; güncel aday `karga24-tools/worker-candidate/` klasöründedir, bkz. "Cloudflare Worker adayı". |
| `worker-fresh.js` | **Eski alternatif** Worker denemesi: `index.html`'i GitHub `main` dalından ham çekip servis eden yaklaşım. Güncel adayda bu yol yoktur. |
| `wrangler.toml` | Eski Worker tanımı: `name = "karga24-seo"`, `main = "worker.js"`, `[assets]` binding'i ve `run_worker_first` listesi. Adayın kendi `wrangler.toml`'u tools klasöründedir. |
| `.gitignore` | `.DS_Store`, `Thumbs.db`, `desktop.ini`, `node_modules/`. |

## SEO ve erişilebilirlik notları (`index.html`)

- `<head>` içinde `description`, `robots` (`index, follow, max-image-preview:large`),
  `canonical`, `og:*` ve `twitter:*` meta seti ile RSS `<link rel="alternate">` bulunur.
- Yapısal veri: `application/ld+json` ile `WebSite` şeması (publisher: Berkan Yeşilesma).
- Rota bazlı meta güncellemesi JavaScript ile yapılır: bölüm sayfalarında genel set,
  tek yazı sayfasında yazının başlığı/açıklaması/kapak görseli kullanılarak
  `og:*`, `twitter:title/description/image` ve `canonical` güncellenir.
  (JS çalıştırmayan sosyal botlar için önizleme üretimi Worker adayı konusudur.)
- Kart görselleri: `coverImg()` varsayılan olarak `loading="lazy"` atar;
  öne çıkan görsel (tek yazı kapağı, başlık logosu) `fetchpriority="high"` taşır.
- Erişilebilirlik: içeriğe atlama bağlantısı (`.skip-link`), görünür odak
  halkası (`:focus-visible`) ve `prefers-reduced-motion` altında animasyon/
  geçişlerin kapatılması.

## Yerelde açmak

`index.html` mutlak yollar kullandığı için (ör. `/logo-sm.png`, `/rss.xml`,
`/yazilar`) dosyaya çift tıklamak yerine repo kökünden statik bir sunucuyla
açmak daha sağlıklıdır:

```powershell
cd karga24-github
python -m http.server 8000
```

Sonra tarayıcıda <http://localhost:8000/> adresini açın. Yazılar Supabase'den,
fontlar ve kütüphaneler (Supabase JS, Chart.js, Leaflet) CDN'lerden geldiği
için sayfanın tam görünmesi ağ bağlantısı gerektirir. Panel: <http://localhost:8000/panel/>

> Not: Basit statik sunucular SPA derin yollarında (ör. `/yazi/3`) 404
> verebilir; canlıdaki SPA geri dönüşü GitHub Pages'in `404.html`
> davranışına dayanır.

## Feed üretimi (`sitemap.xml` + `rss.xml`)

Statik `sitemap.xml` ve `rss.xml`, repo dışındaki
`../karga24-tools/generate-feeds.ps1` scriptiyle üretilir. Script, Supabase'deki
`published=true` yazıları okuyup iki dosyayı da `karga24-github/` içine
üzerine yazar; yeniden çalıştırmak güvenlidir:

```powershell
# PowerShell'de, karga24-github klasöründeyken:
Set-ExecutionPolicy -Scope Process Bypass -Force
& ..\karga24-tools\generate-feeds.ps1
```

## Yayınlama

- GitHub Pages, `main` dalına push ile deploy eder; tek yayın kaynağı budur.
- Deploy öncesi mutlaka yukarıdaki feed komutunu çalıştırın; yeni yayınlanmış
  yazılar `sitemap.xml` ve `rss.xml` içine böyle girer.
- `sitemap.xml` / `rss.xml` dosyalarını elle düzenlemeyin; script her girişte
  üzerine yazar.

## Cloudflare Worker adayı (deploy bekliyor)

**Durum:** Aday hazırlandı, **henüz deploy edilmedi** — Cloudflare'a
giriş/token kullanımı ve GitHub'a publish bu iş kapsamında yapılmadı.

- Konum: `../karga24-tools/worker-candidate/` (`worker.js`, `wrangler.toml`, `REPORT.md`).
- Tasarım: Worker yalnızca 3 route'ta devreye girer.
  - `/sitemap.xml` ve `/rss.xml`: Supabase `site-feeds` fonksiyonundan beslenir,
    gövde korunarak `content-type: application/xml; charset=utf-8` düzeltilir.
  - `/yazi/*`: Yalnızca sosyal bot kullanıcısı ajanı geldiyse ve yazı
    `published=true` ise makaleye özel önizleme HTML'i (og/twitter/canonical)
    üretilir. Diğer herkes `fetch(request)` ile GitHub Pages origin'ine
    passthrough olur.
  - Asset binding'i ve GitHub raw'dan index çekme yoktur; repo kökündeki
    `worker.js` / `worker-fresh.js` eski denemelerdir.
- Gerekçe, eski iki dosyayla karşılaştırma, riskler ve test adımları:
  `../karga24-tools/worker-candidate/REPORT.md`.

### Deploy adımlarının özeti

Ayrıntı ve test komutları `REPORT.md` §3-§4 içindedir; sıra özetle:

1. Ön şartlar: `main` üzerindeki güncel `index.html` yayın durumunu teyit et,
   test edilecek yayınlanmış bir yazı `id`'si belirle. Deploy aday klasöründen
   yapılır; dosyalar `karga24-github/` altına kopyalanmaz.
2. Node.js LTS kur, PowerShell'i yeniden aç:
   `node --version`, `npm --version`, `npm install -g wrangler`, `wrangler --version`.
   (Adayı hazırlayan rapora göre bu makinede Node/wrangler henüz yok;
   `wrangler deploy --dry-run` bile koşulamadı.)
3. Cloudflare token'ını **kendi tarayıcından** üret (Workers Scripts: Edit
   şablonu) ve yalnızca kendi PowerShell oturumunda
   `$env:CLOUDFLARE_API_TOKEN` olarak tanımla; token sohbete yazılmaz.
4. Aday klasöründe `wrangler whoami` ile hesabı/zone'u doğrula.
5. `wrangler deploy --dry-run` ile kuru paketleme kontrolü yap; route formatı
   hatası verirse `REPORT.md`'deki kısa string formuna çevir.
6. `wrangler deploy` çalıştır; çıkan route'ların (`/sitemap.xml`, `/rss.xml`,
   `/yazi/*`) aktif olduğunu kaydet.
7. Hemen testler: feed başlıkları (`curl.exe -I`), bot önizlemesi
   (`WhatsApp` / `facebookexternalhit` UA'sı), normal kullanıcıda passthrough
   ve ana sayfa/`robots.txt` değişmedi kontrolü.
8. Geri alma: Sorun çıkarsa Worker route'larını kaldır (veya `wrangler delete`);
   site anında GitHub Pages origin davranışına döner.
