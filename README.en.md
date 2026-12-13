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

## This thing is built to instantly track the uptime of multiple pages, services and networks, see when something goes down (downtime), how long it takes to respond (latency), and get real-time alerts so you can react fast without guessing what went wrong.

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
> 🚧 **New in 2.0, under validation:** the database moves from MongoDB to SQLite (no database container; guided migration from 1.x) and CVE alerts arrive. Tested with the full suite, a federation lab mixing 1.6.0 and 2.0, and a real migration; pending the production instances.
>
> 🚧 **Recently implemented, under validation:** federation of up to 5 independent Azkin instances across different geographic locations (token-based enrollment, mTLS communication with self-signed certificates, periodic polling, and a "By region/Combined" view), to compare the status of the same service as seen from multiple regions without depending on a central server. Verified end-to-end locally; still pending real production use. Details in [ISSUES.md](./ISSUES.md),  and [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) §14.

---

## ✨ Key Features

- **Multi-admin without tenant isolation:** all Admins share the same pool of monitors, notification channels, and backups; any Admin can edit, reset the password of, lock, or delete another Admin's account from `/settings` (with self-lock/self-delete protection).
- **Viewers with granular permissions:** read-only accounts with access to "everything," a specific group, or a single monitor; includes an extended-session mode (TV/Kiosk) with a 1-year token and a UI with larger fonts/spacing for big screens.
- **Public API with API Keys:** integrate Azkin with external systems via `X-API-Key` (`read`/`write` scopes), without relying on a user session. See [`docs/api-publica.md`](./docs/api-publica.md).
- **Bulk monitor import (CSV):** drag-and-drop upload with per-row error reporting, without discarding the rest of the batch when a row is invalid.
- **DEGRADED status and adaptive monitoring:** an HTTP monitor responding with high latency, or that is down but whose host is still alive at the network level (ping/TCP), is distinguished from a total outage instead of being marked as pure DOWN; while DOWN or DEGRADED, the check interval automatically speeds up until it recovers. Thresholds configurable from `/settings`.
- **Maintenance module:** alert-silencing windows with granular scope (everything, a group, or specific monitors) and scheduled or immediate mode — the real heartbeat keeps being recorded, only notifications are suppressed while the window is active.
- **Extended audit history:** logging and querying from `/settings` of administrative action types (login attempts, CRUD on monitors/notifications/viewers/admins/API Keys/maintenance), with detail on which fields changed in each edit.
- **Multichannel notifications with templates:** email, Slack, Discord, Telegram, and generic webhooks, with configurable templates per event type, a clickable variable cheatsheet, and an emoji picker.
- **Secure session:** the access token lives in memory (never in `localStorage`); the session is renewed via an `HttpOnly` refresh cookie, rotated on every use. Each token carries a `typ` claim (`access`/`refresh`) that prevents using one in place of the other, and locking/deleting an account cuts off its access on the next request (no need to wait for the token to expire on its own).
- **Security hardening:** a batch of fixes from a full security audit — restored TLS certificate validation in email alerts, current password required to change your own and IDOR protection when resetting another Admin's password, HTML/JSON/Markdown escaping in reports and notifications, CSV formula-injection neutralization, masked SNMP credentials for Viewers, security headers (`helmet`), and a non-root backend container. Full details in [`ISSUES.md`](./ISSUES.md).
- **Theme Modes (plug-in):** a configurable easter egg — each mode is a folder of GIFs (`assets/huevo/<id>/`) discovered live by the backend, no rebuild or redeploy needed to add a new one. On a group chart, each monitor draws a different GIF from the active mode instead of always repeating the same one, prioritizing down/degraded monitors. Admins can enable/disable modes from `/settings`.
- **CVE alerts (2.0):** passive inventory of the software running behind each HTTP/SNMP monitor (web server, CMS, plugins, JS libraries, operating system) and alerts by email and through the monitor's channels when a critical CVE affects it. Sources: NVD, ENISA EUVD, the CISA KEV catalog and, optionally, OpenCTI. A `/security` panel with summary, findings, inventory and per-site views; off by default, enabled in Settings → Security (CVE). Each monitor can be set to "Skip CVE analysis" (third-party sites). Details in [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) §15.
- **DNS Diagnostic Tool:** a one-off query from the navbar (forward and reverse resolution, with an optional DNS server to query against) to check a single DNS server on the fly without creating a monitor — persists nothing, available to any logged-in role.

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

**Technical notes** (measured on 2026-12-13 on a 2.0 instance with 21 monitors and CVE alerts enabled):

- **Less than 1.x:** without the MongoDB container, the compose limits add up to 1.25 GB (backend 1 GB, frontend 256 MB), versus ~3.25 GB in 1.x. At rest the backend uses ~76 MB and the frontend ~17 MB.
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
| [docs/instalacion-docker.md](./docs/instalacion-docker.md)  | Docker installation manual: environment variables, production, hot-reload development, HTTPS (terminated at nginx), upgrading from 1.x to 2.0 (MongoDB → SQLite), backups, network requirements, common issues. |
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

**Coming from Azkin 1.x (MongoDB)?** Migrate the data before starting 2.0: follow ["Actualizar de 1.x a 2.0"](./docs/instalacion-docker.md#7b-actualizar-de-1x-a-20-mongodb--sqlite) (Spanish). If 2.0 starts without migrating, the backend stops with a notice instead of starting empty.

```bash
cp .env.example .env        # adjust credentials before bringing up the environment

# Production with the images published on GHCR (version set by AZKIN_VERSION in .env)
docker compose pull && docker compose up -d

# Production building the images on the server from source
docker compose build --no-cache && docker compose up -d

# Development with hot-reload (Web on :4200)
docker compose -f compose.dev.yaml build --no-cache && docker compose -f compose.dev.yaml up -d
```

Full guide (environment variables, verification, HTTPS, backups, common issues) in [`docs/instalacion-docker.md`](./docs/instalacion-docker.md).

---

## 🛡️ Security and Auditing

This space is configured under strict security standards and is used exclusively for authorized monitoring and perimeter security / network availability audits.

_Designed under Clean Architecture and Spec-Driven Development principles._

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
git diff v1.6.0..v2.0.0
```

Recommended relationship between artifacts:

- Every release in `CHANGELOG.md` should have a corresponding Git tag.
- If Docker images are published, use the same version tag (e.g. `2.0.0`) to maintain traceability.

### 1.x line (MongoDB)

Since 2.0.0 Azkin uses SQLite. The last MongoDB release, 1.6.0, lives on the
[`release/1.x`](https://github.com/athomo001/azkin/tree/release/1.x) branch and the `v1.6.0` tag (images `ghcr.io/athomo001/azkin-*:1.6.0`). That branch gets no
new features. Moving from 1.x to 2.0 requires a one-time data migration: see
[`docs/instalacion-docker.md`](./docs/instalacion-docker.md) §7b.
