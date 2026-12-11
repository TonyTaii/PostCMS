<p align="center">
  <img src="assets/icon.png" alt="StaticPress" width="112" />
</p>

<h1 align="center">StaticPress</h1>

<p align="center">
  <strong>Convert any rendered WordPress site into a fast, SEO-ready static website — with a native Rust desktop app for Windows &amp; macOS.</strong>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.vi.md">Tiếng Việt</a>
</p>

---

## Overview

**StaticPress** is a standalone Rust desktop and CLI application that crawls a WordPress website, renders JavaScript-heavy pages (Elementor, Breakdance, Swiper, GSAP, Lottie, lazy-loaded media) via your system's Chrome or Edge browser, rewrites internal links and CSS assets to portable relative paths, preserves SEO metadata, generates clean static sitemaps/`robots.txt`, strips WordPress backend clutter, and deploys directly to **Bunny.net Edge Storage** or **GitHub** (GitHub Pages).

No Python, Node.js, or 300 MB bundled browser runtime required.

---

## Features

- **Native Cross-Platform Desktop App (`egui / eframe`)**
  - Single ~10 MB executable on Windows (`StaticPress.exe`) and `.app` bundle on macOS (`arm64` & `x64`), with a custom app icon and zero console popup.
  - Uses your existing **Google Chrome** or **Microsoft Edge** over Chrome DevTools Protocol (CDP).
- **Full WordPress Rendering & Static Conversion**
  - Discovers pages from `robots.txt` and XML sitemaps (including sitemap indexes) and expands via internal links.
  - Auto-scrolls pages to trigger lazy-loaded images/media and waits for animations/sliders to hydrate.
  - Restores detached **Elementor Pro Popup** templates (e.g., mobile hamburger drawer menus) and injects a lightweight static fallback so popups work reliably on static hosting.
  - Automatically writes static HTML redirect stubs when WordPress redirects a menu slug to a different final URL (preventing 404s).
  - Downloads CSS, JS, fonts, images, video, audio, and PDFs; recursively resolves and rewrites `url(...)` inside external and inline CSS.
  - Incremental builds via `.staticpress-manifest.json` (sitemap `lastmod` + HTTP `ETag` / `Last-Modified` 304) and single-page refresh.
  - Built-in local broken-link checker.
- **Static SEO Preservation & Cleanup**
  - Preserves `<title>`, `description`, `robots`, `canonical`, `hreflang`, Open Graph (`og:*`), Twitter Cards (`twitter:*`), and Schema.org JSON-LD (normalizing internal SEO URLs to valid static absolute URLs, downloading referenced images, and stripping broken WordPress `SearchAction`).
  - Converts or generates clean static `robots.txt`, `sitemap_index.xml`, and `page-sitemap.xml` (removing broken WordPress `.xsl` stylesheet links and unexported URLs).
  - Strips unnecessary WordPress endpoints and markup (`/wp-json/`, `/xmlrpc.php`, `/wp-admin/`, `/wp-login.php`, `/feed/`, oEmbed/RSD/wlwmanifest/pingback/shortlink tags, WordPress generator meta tags, `wp-emoji`, placeholder styles, `#wpadminbar`).
- **One-Click Deployment**
  - **Upload Bunny.net**: Concurrent streaming `PUT` upload with SHA-256 checksum verification.
  - **Upload GitHub**: Sign in with a Personal Access Token or `gh` CLI, pick an existing repository or create a new Public/Private repository, optionally add `.nojekyll` and `CNAME`, then commit & push in one click.

---

## Download & Run (No Setup Required)

Download the latest prebuilt binary from the **[GitHub Releases](../../releases)** page (or **[Actions Artifacts](../../actions)**):

| Platform | Download | How to Run |
|---|---|---|
| **Windows (x64)** | `StaticPress-Windows-x64.zip` | Unzip and double-click **`StaticPress.exe`** |
| **macOS (Apple Silicon M1–M4)** | `StaticPress-macOS-arm64.zip` | Unzip, drag **`StaticPress.app`** to Applications |
| **macOS (Intel)** | `StaticPress-macOS-x64.zip` | Unzip, drag **`StaticPress.app`** to Applications |

> **macOS first-launch note:** Because the app is not notarized with an Apple Developer certificate, run this once after moving `StaticPress.app` to `/Applications`:
> ```bash
> xattr -cr /Applications/StaticPress.app
> ```
> Then double-click **StaticPress** normally.
>
> **Requirements:** Google Chrome or Microsoft Edge installed on your machine (and `git` if using the **Upload GitHub** tab).

---

## Using the Desktop App

1. **Convert static**
   - Enter the WordPress URL (e.g. `https://example.com`), optional static site folder name, output `dist` directory, and worker count.
   - Click **Scan list** (`Quét danh sách`) if you want to refresh a single page, or keep **All pages** (`Tất cả trang`) for a full export.
   - Click **Start conversion** (`Bắt đầu chuyển đổi`). Output is saved to `dist/<site-name>/`.
2. **Upload Bunny.net**
   - Select your exported static folder, paste your Bunny Storage **Access Key / Password** and **Storage Zone Region Endpoint** (e.g. `https://sg.storage.bunnycdn.com/your-zone`), and click **Upload**.
3. **Upload GitHub**
   - Sign in with a GitHub Personal Access Token (`repo` scope) or click **Use gh CLI**.
   - Choose an existing repository or switch to **Create new repo** (Public/Private).
   - Set branch, commit message, optional custom domain (`CNAME`), keep `.nojekyll` checked for GitHub Pages, and click **Commit & Push**.

*Credentials (Bunny Access Key and GitHub Token) are kept strictly in memory and never written to disk or manifests.*

---

## CLI Usage

`StaticPress` also works as a command-line tool when arguments are provided:

```bash
# Export a WordPress site with 6 parallel workers
StaticPress export https://example.com -o dist/example -w 6

# Full rebuild ignoring incremental cache
StaticPress export https://example.com -o dist/example --no-incremental

# Discover page URLs from robots.txt and sitemaps
StaticPress discover https://example.com

# Check an exported folder for broken local links
StaticPress check dist/example
```

---

## Building from Source

Requires [Rust](https://rustup.rs/) (stable toolchain).

```bash
git clone https://github.com/TonyTaii/staticpress.git
cd staticpress

# Run unit tests
cargo test

# Build optimized release binary
cargo build --release
```

The compiled executable is created at:
- Windows: `target/release/StaticPress.exe`
- macOS / Linux: `target/release/StaticPress`

### Automated Cross-Platform Releases

Pushing a version tag (e.g. `git tag v0.3.0 && git push origin v0.3.0`) triggers [`.github/workflows/build-release.yml`](.github/workflows/build-release.yml), which builds and publishes `StaticPress-Windows-x64.zip`, `StaticPress-macOS-arm64.zip`, and `StaticPress-macOS-x64.zip` automatically to GitHub Releases.

---

## Project Structure

```text
.
├── assets/             # App icon sources (.svg, .png, .ico, .icns)
├── src/
│   ├── main.rs         # GUI/CLI entry point & window icon setup
│   ├── app.rs          # egui/eframe desktop UI (Convert, Bunny, GitHub tabs)
│   ├── exporter.rs     # Headless Chrome/Edge crawler, popup restore, redirects, asset downloader
│   ├── discovery.rs    # robots.txt & recursive XML sitemap discovery
│   ├── rewrite.rs      # HTML/CSS rewriter, SEO preservation, WP cleanup, popup fallback
│   ├── seo.rs          # Static robots.txt, sitemap_index.xml & page-sitemap.xml generator
│   ├── urls.rs         # URL normalization, static mapping & WP endpoint filtering
│   ├── state.rs        # Atomic incremental build manifest (.staticpress-manifest.json)
│   ├── checker.rs      # Local broken-link checker
│   ├── bunny.rs        # Concurrent Bunny.net Edge Storage uploader (SHA-256)
│   └── github.rs       # GitHub REST API auth/repo management & static site git push
├── build.rs            # Embeds Windows .ico & binary metadata
└── Cargo.toml
```

---

## Notes & Limitations

- Only mirrors the target origin; third-party CDN assets remain intact.
- Sites behind authentication, CAPTCHAs, or unbounded infinite scroll require custom handling.
- Respect website crawl permissions; if `robots.txt` disallows crawling the root URL, export stops automatically.
