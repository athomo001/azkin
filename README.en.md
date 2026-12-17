# <p align="center"><img src="assets/logo-azkin.png" alt="Azkin Logo" width="220"/></p>

# <p align="center">Azkin</p>

<p align="center">
  <strong>Professional real-time monitoring and network services platform.</strong>
</p>

<p align="center">
  <a href="./README.md">🇪🇸 Español</a> | 🇬🇧 English
</p>

<p align="center">
  <a href="https://github.com/sponsors/athomo001">
    <img src="https://img.shields.io/badge/Sponsor-GitHub%20Sponsors-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Sponsor on GitHub Sponsors" />
  </a>
</p>

> 🗿 **The name:** **Azkin** (from Mapudungun **azkintun**) means to look into the distance, to contemplate the horizon, to peer out or watch from a lookout point — exactly what this platform does with your services.

---

## 🚀 Overview

**Azkin** is a solution for monitoring the availability, integrity, and performance of web services and networks in real time.

> 📚 **Plain-language explanation**

## está pensada para ver el  uptime de varias páginas, servicios y redes, ver  caidas  (downtime), cuánto se demora en responder (latency)  y si se puede sus vulnes  si las web' comentan la version  en su cabezeras

The platform supports multiple types of checks:

- **HTTP/HTTPS:** Latency, response codes, keyword validation (presence/absence), and smart **Cloudflare WAF** detection/bypass.
- **Ping (ICMP):** Status check at the network layer.
- **Port (TCP/UDP):** Generic socket monitoring — IP/hostname + port + protocol — for internal services with no web interface (SSH, RDP, SMB, or any one-off case).
- **DNS Resolver:** Active DNS query (A, AAAA, CNAME, MX, TXT records) against a specific server — confirms an internal or external DNS server actually resolves names, not just that it answers ping.
- **Passive Push:** Passive agent (remote heartbeat toward Azkin).
- **SNMP (v1/v2c/v3):** Advanced OID reading for network equipment.
- **24h Uptime:** Percentage availability calculation per monitor and per group for operational tracking.
- **CVE alerts:** on the same HTTP and SNMP monitors, detects which software and version they run and alerts when a critical CVE affects them (see [Key Features](#-key-features)).

For a detailed design of the Clean Architecture, how the Cloudflare WAF bypass works, Theme Modes, and data modeling, see the [Azkin Architecture Documentation](./docs/ARCHITECTURE.md).
To integrate external systems (Grafana, scripts, CI/CD) without using a user session, see the [Public API Documentation](./docs/api-publica.md).

> ⚠️ **Status: Beta.** Azkin is under active development. The core features run stably in daily use, but the following still need deeper testing: edge cases across the different monitor types (SNMP, Passive Push, DNS), high volumes of concurrent monitors, and several admin flows (Viewers, backups, TLS) under real production conditions. Backend and frontend have automated tests (`node:test` and Vitest) that run in CI on every push. Please report any bug you find.
>
> 🚧 **Recently implemented, under validation:** federation of up to 5 independent Azkin instances across different geographic locations (token-based enrollment, mTLS communication with self-signed certificates, periodic polling, and a "By region/Combined" view), to compare the status of the same service as seen from multiple regions without depending on a central server. Verified end-to-end locally; still pending real production use. Details in [ISSUES.md](./ISSUES.md),  and [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) §14.

---

## ✨ Key Features

- **CVE alerts (new in 2.0):** passive inventory of the software and version behind each HTTP/HTTPS and SNMP monitor, matched against **NVD**, **ENISA EUVD**, **CISA KEV**, and optional **OpenCTI**. Displays both critical findings above the configurable CVSS threshold (with email alerts, `CVE_CRITICAL` channel events, and optional PDF/email report sections) and normal below-threshold vulnerabilities, with scoped read-only Viewer access and per-monitor opt-out. `/security` panel; configure it in **Settings → Security (CVE)**. See [details below](#-security-cve-module-passive-detection-and-vulnerability-tracking) and [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) §15.
- **DEGRADED status and adaptive monitoring:** tells a slow response, or a down service on a host that is still alive, apart from a full outage, and speeds up checks until it recovers.
- **Multichannel notifications:** email, Slack, Discord, Telegram and webhooks, with templates per event type.
- **Maintenance:** scheduled or immediate windows that silence alerts (everything, a group or specific monitors) while still recording.
- **Availability reports:** scheduled PDFs by email, in each report's own time zone.
- **Multi-region federation:** up to 5 instances compare the status of the same service seen from different places, with no central server.
- **Users:** multiple Admins sharing one pool of monitors, and read-only Viewers scoped to everything, a group or a monitor, with a TV/Kiosk mode.
- **Public API with API Keys** (`read`/`write`) for Grafana, scripts or CI. See [`docs/api-publica.md`](./docs/api-publica.md).
- **Encrypted backups and bulk import:** full backup protected by a passphrase, asset export between instances, and CSV import.
- **Security:** in-memory access token with a rotated refresh cookie, brute-force lockout, secrets encrypted at rest, egress policy, and an audit log of every admin action.
- **Extras:** DNS diagnostics from the navbar and Theme Modes (GIFs added without redeploying).

---

## 📸 Screenshots

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/Azkin_01_Dashboard_General_modo_claro.png" alt="General Dashboard — light mode" width="100%"/>
      <br/><strong>General Dashboard — light mode</strong>
    </td>
    <td align="center" width="50%">
      <img src="assets/Azkin_02_Dashboard_General_modo_oscuro.png" alt="General Dashboard — dark mode" width="100%"/>
      <br/><strong>General Dashboard — dark mode</strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="assets/Azkin_03_Grafica_con_grupos.png" alt="Group view with real-time latency comparison chart" width="100%"/>
      <br/><strong>Group view — real-time latency comparison</strong>
    </td>
    <td align="center" width="50%">
      <img src="assets/Azkin_09_Dashboard_ingles.png" alt="General Dashboard in English" width="100%"/>
      <br/><strong>Multi-language support (Spanish/English)</strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="assets/Azkin_07_Configuracion_espanol.png" alt="Settings panel in Spanish" width="100%"/>
      <br/><strong>Configuración — same panel, in Spanish</strong>
    </td>
    <td align="center" width="50%">
      <img src="assets/Azkin_08_Configuracion_ingles.png" alt="Settings panel in English" width="100%"/>
      <br/><strong>Settings — alert channels, viewers, maintenance, Theme Modes and more</strong>
    </td>
  </tr>
</table>

### 🔐 Security (CVE) Module: passive detection and vulnerability tracking

On top of your existing HTTP/HTTPS and SNMP monitors, Azkin builds a software inventory and matches versions against public vulnerability feeds, separating **critical alerts** (at or above the CVSS threshold set in Settings) from **normal vulnerabilities** (below the threshold, kept visible for tracking without triggering alert noise).

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/Azkin_10_Seguridad_CVE_resumen.png" alt="Security (CVE) Module — Overview with example services" width="100%"/>
      <br/><strong>Overview (<code>/security</code>) — example services (<code>Portal Demo</code> / <code>Tienda Web</code>)</strong><br/>
      <sub>KPI cards dynamically aligned to the configured threshold (<code>≥ 7.0</code>): top table for critical/high CVEs above the threshold and bottom table for all open CVEs, including normal below-threshold findings.</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/Azkin_12_Seguridad_Hallazgos.png" alt="Security (CVE) Module — Findings management" width="100%"/>
      <br/><strong>Findings (<code>/security</code>) — per-CVE details and triage</strong><br/>
      <sub>Filters by status, group, minimum score and KEV catalog, CVSS score, <code>EUVD</code> ID, <code>EPSS</code>, <code>Posible backport</code> badge, and triage actions.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="assets/Azkin_11_Seguridad_Por_sitio.png" alt="Security (CVE) Module — Per-site inventory and findings" width="75%"/>
      <br/><strong>Per site (<code>/security</code>) — software inventory and site findings</strong><br/>
      <sub>Detected components (<code>AUTO</code> / <code>CONFIRMED</code> / <code>SUGGESTED</code>), technical evidence (<code>http_header</code>), manual/inherited entries, and toggle to show below-threshold findings.</sub>
    </td>
  </tr>
</table>

**What this capability includes:**

- **Scheduled passive fingerprinting (every 24 h) and on-demand scans:** inspects HTTP headers, meta tags, HTML comments, cookies, and up to 20 JS/CSS assets (small `Range` requests), plus SNMP v1/v2c `sysDescr`.
- **Inventory management:** classifies entries as `AUTO` (exact version + resolved CPE) or `SUGGESTED` (missing version or unclear vendor), supports **manual entries**, **inheriting components from another monitor**, and **Skip CVE analysis** per external monitor.
- **Multiple feeds & dynamic threshold:** queries **NVD** (optional API key), **ENISA EUVD** (parallel or fallback, adding `EUVD-*` IDs), **CISA KEV** (active exploitation), and optional **OpenCTI** enrichment; also supports optional **scheduled email/PDF report sections** with their own minimum CVSS score and scoped read-only **Viewer** access.

**Real limitations to keep in mind:**

- **Passive fingerprinting, not an active scanner or pentest:** Azkin does not perform fuzzing, injection tests, authenticated audits, or port scanning; it only evaluates versions publicly exposed via HTTP headers, asset banners, metadata, cookies, or SNMP `sysDescr`.
- **Hidden versions behind WAFs, CDNs, or reverse proxies:** if a server hides version numbers (e.g., bare `Server: nginx`, Cloudflare-masked headers) or runs unexposed backend stacks (databases, runtimes, internal packages), components remain `SUGGESTED` without a version or require **manual entry / inheritance**.
- **Linux distribution backport false positives:** distro-maintained packages (Debian, Ubuntu, RHEL) often patch CVEs without bumping the upstream version number; version/CPE matching can flag those (`backportPossible`) until an Admin reviews and ignores them with a reason.
- **Covered monitor types:** automatic detection only runs on **HTTP/HTTPS** and **SNMP v1/v2c** monitors (Ping, TCP/UDP, DNS, and Passive Push monitors only support manual component entries).
- **External API rate limits & pagination:** NVD without an API key is rate-limited to 1 request every 6 s (0.6 s with an API key); overly broad EUVD queries can fail if they exceed its pagination cap when vendor scoping is missing. Mandatory email alerts require configuring the **Application SMTP**.

> [!WARNING]
> **Seeing `0` vulnerabilities on a site behind a CDN or WAF?**
>
> **Showing `0` CVEs does not guarantee the origin server is clean when a proxy sits in front.** Providers like **Cloudflare, Akamai, Amazon CloudFront, Imperva, Sucuri, Fastly, or Vercel** strip/replace origin headers (`Server`), serve cached responses without version metadata, or intercept automated requests with anti-bot challenges (`HTTP 403/429/503`). Without a visible version, Azkin **cannot match CVEs**, and the monitor detail view will explicitly flag the detected CDN/WAF.
>
> **If you want Azkin to read versions from the internet, the ball is in your CDN/WAF court:**
> - **IP allowlist / whitelist:** add your Azkin server's public IP to your WAF allowlist or create a **Skip** rule (Cloudflare Custom Rules, Akamai Bot Manager, AWS WAF, etc.) to bypass bot challenges and blocking rules.
> - **Secret header exception:** configure a CDN/WAF bypass rule matching a private header (e.g., `X-Azkin-Check: <secret>`) and add it under **HTTP Headers** when editing the monitor in Azkin.
> - **Header preservation:** if your CDN/proxy strips version headers or overwrites `Server`, external passive fingerprinting cannot see the origin stack unless allowed by the CDN.
>
> **Safer alternative without exposing public versions:** point a monitor at the **direct internal origin URL** and use **Inherit from another site** in `Security (CVE) → Per site`, or register components via **+ Manual entry**.

### 🎭 Theme Modes in action

Each mode draws a different GIF per monitor within the same group chart — no more seeing the same character repeated on every line.

<table>
  <tr>
    <td align="center" width="33%">
      <img src="assets/modo-nyancat.png" alt="NyanCat mode over a single monitor chart" width="100%"/>
      <br/><strong>NyanCat</strong> (the classic)
    </td>
    <td align="center" width="33%">
      <img src="assets/modo-sonic.png" alt="Sonic mode — a different character per line in the group" width="100%"/>
      <br/><strong>Sonic</strong> — a different character per line
    </td>
    <td align="center" width="33%">
      <img src="assets/modo-uma.png" alt="Uma Musume mode — a different character per line in the group" width="100%"/>
      <br/><strong>Uma Musume</strong> — same idea, another GIF set
    </td>
  </tr>
</table>

---

## 🛠️ Tech Stack

- **Frontend:** Angular 22 (Signals, Standalone Components, ECharts, Tailwind CSS).
- **Backend:** Node.js (>= 24.13.0) + Express 5.x + TypeScript (Strict).
- **Database:** SQLite (`node:sqlite`, embedded in the backend: no separate database server).
- **Infrastructure:** Docker & Docker Compose.
- **Package Manager:** pnpm (>= 11.21.0).

---

## 💻 System Requirements

Calculated from the project's actual architecture (2 containers: `azkin-back`, which holds the SQLite database, and `azkin-front`), not generic figures.

| Resource          | Minimum                                                                                                                      | Recommended                                                                           |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Operating System  | 64-bit Linux x86-64/ARM64, or Windows/macOS with Docker Desktop                                                             | 64-bit Linux (Ubuntu 22.04+/Debian 12+), x86-64-v2 (ARM64: build the image locally)  |
| CPU               | 1 vCPU                                                                                                                      | 2 vCPU                                                                                |
| RAM               | 1 GB                                                                                                                        | 2 GB                                                                                  |
| Storage           | 2 GB free                                                                                                                   | 10 GB on SSD                                                                          |
| Network           | Outbound internet for HTTP/ICMP/TCP/DNS/SNMP and notifications; inbound only on the frontend port (see details below)      | Same + low internal latency (already covered by `azkin-network`)                      |
| Software          | Docker Engine 24+ and Docker Compose v2                                                                                    | Docker Engine 24+ and Docker Compose v2                                               |
| Supported scale   | ~20-30 monitors, interval ≥ 60 s, one Admin                                                                                | Dozens-hundreds of monitors, default concurrency (`AZKIN_CHECK_CONCURRENCY=50`)       |

**Technical notes** (measured on a real instance with 21 monitors and CVE alerts enabled):

- **Low footprint:** the compose memory limits add up to 1.25 GB (backend 1 GB, frontend 256 MB). At rest the backend uses ~76 MB and the frontend ~17 MB.
- The 2 images download as ~100 MB compressed (`azkin-backend` ~72 MB, `azkin-frontend` ~29 MB) and take ~430 MB unpacked.
- The database is a SQLite file in `data/sqlite` (local disk; never NFS/SMB), with a daily copy in `data/sqlite/backups` (7 by default, `AZKIN_DB_BACKUP_KEEP`). Each heartbeat takes ~80 bytes: 100 monitors every 60 s come to ~350 MB after 30 days, ~2.8 GB counting the 7 copies.
- Each Ping monitor spawns a native `ping` subprocess per check, and the engine runs up to 50 checks in parallel by default — that's where most of the CPU usage comes from, not the Node process itself. CVE alerts add little: detection runs once a day per monitor and the CVE check every 2 h.
- Heartbeats are kept for 30 days; expired data is purged automatically, in batches, every 5 minutes.
- Node.js `>= 24.13.0` / pnpm are only needed if developing outside Docker; to run Azkin with `compose.yaml` nothing else needs to be installed on the host.
- **Network requirements (what to ask your Networking team for):** full table of inbound/outbound ports, protocols per monitor type, and per notification channel in [`docs/instalacion-docker.md`](./docs/instalacion-docker.md) §12.

---

## 📂 Repository Structure

- **[frontend](./frontend)**: Modern SPA client built with Angular 22, featuring a real-time dashboard, comparative latency charts, an availability block heatmap, and premium settings administration.
- **[backend](./backend)**: REST API / WebSockets server with a concurrent monitoring engine using bounded queues, a retry state machine, multichannel notifications, an embedded SQLite database, and software detection for CVE alerts.

---

## 📚 Documentation

| Document                                                    | Content                                                                                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [docs/instalacion-docker.md](./docs/instalacion-docker.md)  | Docker installation manual: environment variables, production, hot-reload development, HTTPS (terminated at nginx), backups, network requirements, common issues. |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)               | Clean Architecture, Cloudflare WAF bypass, Theme Modes, SQLite persistence, authentication, public API, auditing, federation, CVE alerts. |
| [docs/api-publica.md](./docs/api-publica.md)                 | `X-API-Key` authentication, available endpoints, key management, `curl` examples.                                                            |
| `spec/` (local, not versioned in git)                        | Functional specifications by phase (Spec-Driven Development): data model, API contracts, architecture.                                       |
| [CHANGELOG.md](./CHANGELOG.md)                                | Version history (Keep a Changelog + SemVer).                                                                                                  |
| [ISSUES.md](./ISSUES.md)                                      | Backlog of bugs, technical debt, and audit findings, with their documented resolution.                                                       |
| `.env.example` / `backend/.env.example`                      | Complete reference of supported environment variables.                                                                                        |

*Note: the documents above are currently maintained in Spanish only.*

---

## ⚡ Quick Start (Docker)

The platform is fully containerized: `azkin-front` (nginx) and `azkin-back` (API and monitoring engine, with the SQLite database in `data/sqlite`), connected by a dedicated Docker network (`azkin-network`). There is no separate database server.

```bash
cp .env.example .env        # adjust credentials before bringing up the environment

# Production with the images published on GHCR (version set by AZKIN_VERSION in .env)
docker compose pull && docker compose up -d

# Production building from local source code (NO `pull`, for local changes or commits not published to GHCR yet)
docker compose build --no-cache && docker compose up -d --force-recreate

# Development with hot-reload (Web on :4200)
docker compose -f compose.dev.yaml build --no-cache && docker compose -f compose.dev.yaml up -d
```

> ⚠️ If you edited source code or build locally, **do not run `docker compose pull`** — it overwrites your local build with the pre-built GHCR image. Full guide (environment variables, source builds, verification, HTTPS, backups, common issues) in [`docs/instalacion-docker.md`](./docs/instalacion-docker.md).

---

## 🛡️ Security and Auditing

This space is configured under strict security standards and is used exclusively for authorized monitoring and perimeter security / network availability audits.

*Designed under Clean Architecture and Spec-Driven Development principles.*

---

## 🏷️ Versions and Tags

Azkin follows **Semantic Versioning** and publishes releases in `CHANGELOG.md`.
The recommended Git tag convention is:

- `vMAJOR.MINOR.PATCH` (example: `v2.0.0`); `develop` test builds are `vX.Y.Z-dev.N`

Useful commands to view versions by tag:

```bash
# list tags
git tag

# list tags with their message/annotation
git tag -n

# view details of a specific version
git show v2.0.0

# compare two versions
git diff v2.0.0..v2.1.0
```

Recommended relationship between artifacts:

- Every release in `CHANGELOG.md` should have a corresponding Git tag.
- If Docker images are published, use the same version tag (e.g. `2.0.0`) to maintain traceability.
