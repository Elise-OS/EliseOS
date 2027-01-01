<div align="center">

<img src="logo.png" alt="Élise OS logo" width="120" />

# Élise OS

**The local-first home reassurance platform, free for families and caregivers.**

Élise learns a home’s routines from discreet sensors, highlights what is out of the ordinary
and connects an older relative to their family through the living-room TV — without ever sending their data to the cloud.

[![License: Élise OS 1.0](https://img.shields.io/badge/license-%C3%89lise%20OS%201.0-12385f)](LICENSE)
![Version](https://img.shields.io/badge/version-0.1.45-12385f)
![Raspberry Pi 4/5](https://img.shields.io/badge/Raspberry%20Pi-4%20%7C%205-c51a4a)
![Ubuntu 24.04](https://img.shields.io/badge/Ubuntu-24.04-e95420)
![iOS and Android](https://img.shields.io/badge/app-iPhone%20%C2%B7%20iPad%20%C2%B7%20Android-555)
![100% local](https://img.shields.io/badge/data-100%25%20local-2e7d32)
[![Support on Buy Me a Coffee](https://img.shields.io/badge/support-Buy%20Me%20a%20Coffee-ffdd00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/drsamourai)

[🇫🇷 Français](README.md) · **🇬🇧 English** · [🇪🇸 Español](README.es.md) · [🇮🇹 Italiano](README.it.md) · [🇵🇹 Português](README.pt.md)

[Live demo](https://eliseos.paulbreton.dev/demo/?lang=en) · [Website and docs](https://eliseos.paulbreton.dev/en/) · [Download](https://github.com/Elise-OS/EliseOS/releases/latest) · [☕ Support the project](https://buymeacoffee.com/drsamourai)

<img src="docs/images/en/accueil.jpg" alt="Élise OS caregiver home screen" width="900" />

</div>

> [!IMPORTANT]
> Élise OS is a wellbeing product. It is **not a medical device or an emergency service**, and it is no substitute for professional care. An “all is well” status means Élise has adequate sensor coverage and has found no anomaly — never a guarantee of safety.

---

## Contents

- [Why Élise?](#why-élise)
- [Screenshots](#screenshots)
- [Features](#features)
- [How it works](#how-it-works)
- [Safety invariants](#safety-invariants)
- [Privacy](#privacy)
- [Hardware](#hardware)
- [Installation](#installation)
- [Remote access and mobile app](#remote-access-and-mobile-app)
- [Development](#development)
- [Repository layout](#repository-layout)
- [Tech stack](#tech-stack)
- [Documentation](#documentation)
- [Contributing, security and license](#contributing-security-and-license)

---

## Why Élise?

When a parent grows older alone at home, families are caught between two worries: not knowing, or watching too closely.
Élise offers a third way.

- **Reassure without filming.** Motion, contact, temperature and water sensors are enough to understand a day. Cameras stay optional and isolated.
- **Explain rather than alarm.** Élise learns the household’s routine for 14 days before its estimates count, and backs every alert with timestamped facts.
- **Stay connected.** The TV becomes a family screen: messages, photos, today’s appointments and video calls that pick up gently.
- **Truly stay at home.** Everything runs on a small box in the house (Raspberry Pi or Ubuntu server). Remote access goes through the family’s private Tailscale network, never exposed to the Internet.

The project is dedicated to Élise.

---

## Screenshots

Taken from the [public demo](https://eliseos.paulbreton.dev/demo/?lang=en): the fictional “Martin home”, frozen on Tuesday 13 October 2026 at 10:40. Claire, the daughter, looks after her mother Jeanne. The interface is available in French, English, Spanish, Italian and Portuguese; the screens below show the English locale.

### Caregiver space

|                                                                                                                    |                                                                                                     |
| :----------------------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------: |
|                                <img src="docs/images/en/accueil.jpg" alt="Home" />                                 |                      <img src="docs/images/en/activite.jpg" alt="Activity" />                       |
|            **Home** — where Jeanne is, a summary of her day, daily essentials and the next appointment.            |                   **Activity** — a room-by-room timeline of movements and events.                   |
|                               <img src="docs/images/en/alertes.jpg" alt="Alerts" />                                |                       <img src="docs/images/en/liaison.jpg" alt="Notebook" />                       |
| **Alerts** — each situation with the detected fact, the time and what can be checked; take ownership in one click. | **Notebook** — notes shared between caregivers (meals, mood, medication) and upcoming appointments. |
|                              <img src="docs/images/en/logement.jpg" alt="My home" />                               |                        <img src="docs/images/en/proches.jpg" alt="People" />                        |
|        **My home** — rooms described in three questions, sensor health, Zigbee network and coverage by use.        |               **People** — the resident, the caregivers, their roles and permissions.               |
|                           <img src="docs/images/en/affichage-tv.jpg" alt="TV display" />                           |                      <img src="docs/images/en/reglages.jpg" alt="Settings" />                       |
|           **TV display** — messages, photos, videos, schedule and calls sent to the living-room screen.            |                      **Settings** — updates, remote access, accounts, backups.                      |

### Resident TV

<div align="center">
<img src="docs/images/en/tv-resident.jpg" alt="Resident TV screen" width="900" />
</div>

A calm screen, readable from the sofa: message of the day, clock, weather, appointments and photo album. Video calls (self-hosted Jitsi) are announced by a gently rising chime and answered with a single button.

### On a phone

<div align="center">
<img src="docs/images/en/mobile-accueil.jpg" alt="Home on a phone" width="260" />
</div>

---

## Features

### Everyday reassurance

- Last detected presence and a plain-language summary of the day.
- Daily essentials: waking up, meals (fridge), bathroom, outings, front door.
- Local routine learning (Isolation Forest) with a **guarded 14-day learning period**.
- Coverage recommendations: Élise shows which rooms or uses lack sensors.

### Explainable alerts

- Falls, smoke, water leaks, door left open too long, unusual temperature, unusual inactivity…
- Family-configurable alert rules, a full lifecycle (open → acknowledged → resolved) and an auditable history.
- A sensor outage raises an **explicit system alert**, never a false inactivity claim.
- Push notifications carry minimal content; details stay behind the authenticated API.

### Heatwave mode

- Turns itself on when a room stays at 28 °C or more for 30 min (temperature sensors, even without Internet) or when the forecast announces 33 °C or more for today or tomorrow (Open-Meteo, free, no account), or by hand from the family; turns itself off when the heat drops.
- On the TV: a soft amber banner, a "drink a glass of water" reminder every 2 h from 9:00 to 20:00 with a quiet chime, which goes away by itself, and advice for the time of day (shutters in the morning, a fresh face during the day, windows in the evening when it is cooler outside). Your loved one has nothing to press: the TV only shows reminders.
- For the family: a notification when it turns on, an alert if a room stays at 31 °C or more for 1 h, and a dedicated **Settings → Heatwave** tab (web and mobile, next to Box health and Zigbee key) that explains how it works, shows its state and today's figures, turns it on by hand, sets each option and reminds you each year about the town hall heatwave register. Everything runs on the box; it is not a medical device. See [docs/mode-canicule.md](docs/mode-canicule.md) (in French).

### Night path lighting

- When the resident gets up at night, a soft warm light turns on along their way (bedroom → hallway → toilet), then turns itself off after a few minutes without movement.
- One or more starting rooms (motion, presence or getting out of bed), night hours across midnight, rooms to light even without a sensor, brightness, warm white, switch-off delay and a “Test” button.
- The Innr FL 230 C strip is the documented model, but any Zigbee light supported by Zigbee2MQTT works, without the manufacturer’s bridge. A supplementary light, not a medical device. See [docs/chemin-lumineux.md](docs/chemin-lumineux.md) (FR).

### Weekly summary

- Every Sunday evening, the notebook offers a weekly summary for the family: bedtime and getting-up times, getting up at night, meals that seem missed, outings, calendar visits and video calls, alerts, sensors out of order and days without data.
- First, **what changed** compared with the previous weeks, in 3 to 5 plain sentences ("Getting up 40 min later than usual on average"), then one tile per theme with a small 7-day chart. Earlier weeks can be read again.
- **Export as PDF** (one A4 page, made on the box, without any outside service) for the doctor or the nurse: a download on the web, the share sheet on the phone. A notification tells the family on Sunday at 21:00.
- Everything is computed on the box, without Internet. These are estimates from sensors, not a medical device; the summary never shows on the TV. See [docs/bilan-de-la-semaine.md](docs/bilan-de-la-semaine.md) (in French).

### Caregiver coordination

- Shared notebook, visit and appointment calendar, medication tracking.
- Roles: owner, administrator, caregiver; caregivers are invited through private Tailscale access.

### TV screen and calls

- Full-screen resident interface over HDMI/DisplayPort (Chromium kiosk).
- Up to 20 rotating messages, photos, audio, videos, YouTube links and HTTPS streams.
- Self-hosted Jitsi video calls, optional auto-answer, USB button to accept or hang up.
- Automatic TV power-on through HDMI-CEC, Wake-on-LAN, or Home Assistant as a fallback.
- Radio and TV programs: the TV turns on for the chosen program (every week or on a date), then goes back to the home screen.

### Home and compatibility

- **Any device exposed to Home Assistant**: Zigbee (Zigbee2MQTT), Z-Wave, Matter, Wi-Fi, Bluetooth…
- Zigbee adapter ready as soon as it is plugged in: Élise finds the driver and settings (Silicon Labs, Texas Instruments, ZiGate, deCONZ, ZBOSS).
- Sensor not on the list? “My model is not listed” starts a search, shows what the sensor can measure, then installs it.
- Unknown entities stay visible and can be mapped to a bounded capability (`ON_OFF`, `OPEN_CLOSED`, `NUMERIC`, `EVENT_ACTION`) without model-specific code.
- Home described in three questions, on a computer or a phone: the rooms, how they connect, the sensors. Nothing to draw.

### Cameras (optional)

- Local RTSP / ONVIF cameras through go2rtc, WebRTC viewing on a signed five-minute session.
- Privacy mode, push-to-talk intercom, alert snapshots kept for 24 hours.
- Explicit recorded consent required for bedrooms and bathrooms.

### Operations

- Flashable Raspberry Pi image, one-command Ubuntu installer, ARM64/AMD64 container images.
- Updates flagged by a badge, installed after confirmation, with **automatic rollback** if the health check fails.
- Auto-generated secrets, encrypted backups (`age`), automatic data retention.

---

## How it works

```mermaid
flowchart LR
  D["Zigbee · Z-Wave · Matter · Wi-Fi · BLE"] --> HA["Home Assistant"]
  Z["Zigbee sensors"] --> C["Zigbee adapter"] --> Z2M["Zigbee2MQTT"] --> M["Mosquitto"]
  M --> HA
  HA --> B["Élise bridge"]
  B -->|"normalized events · QoS 1"| M
  M --> CORE["Élise Core (API)"]
  CORE --> PG[("PostgreSQL + outbox")]
  PG --> W["Élise Worker"]
  W <--> AI["Élise AI · Isolation Forest"]
  W --> PUSH["Push notifications"]
  CORE --> API["REST + SSE"] --> UI["Caregiver space · Mobile app · TV"]
  CAM["RTSP / ONVIF cameras"] --> G["go2rtc · isolated media plane"]
  G -->|"ticketed WebRTC"| UI
```

1. **Sensors** report through Home Assistant, the universal compatibility layer.
2. **The Élise bridge** maps Home Assistant entities to _capabilities_ (presence, contact, temperature…) and publishes immutable, idempotent normalized events over MQTT.
3. **Élise Core** (NestJS + Prisma) stores observations in PostgreSQL and applies the rules. A _transactional outbox_ makes deferred work recoverable.
4. **Élise Worker** drains the outbox: learning, notifications, webhooks.
5. **Élise AI** (FastAPI + scikit-learn) scores deviations from the routine. It never reads the home bus and never creates alerts: only Core decides, behind a confidence and persistence gate.
6. **The interfaces** (React dashboard, Expo app, TV screen) use the REST API and real-time SSE streams.

Home Assistant, Zigbee2MQTT and Mosquitto are internal engines: they never appear in the family experience. Architecture decisions are recorded in [`docs/adr`](docs/adr).

---

## Safety invariants

Élise is built around invariants covered by tests:

1. A sensor outage produces an explicit system alert, never an inactivity claim.
2. Machine-learning results require confidence, persistence and a Core policy gate.
3. Cold start uses only family-confirmed rules; learned scoring stays informational for at least 14 complete days.
4. Replayed events cannot create duplicate observations or SOS alerts.
5. Alert changes are append-only, auditable transitions.
6. Unknown Home Assistant capabilities are visible but ineligible for alert logic until explicitly mapped.
7. Push notifications contain only a generic status and an identifier.
8. A negative camera detection never proves absence.
9. Camera credentials, streams, images and audio never enter observations, AI features, push payloads or logs.
10. Camera access is authenticated and audited; the microphone works only as explicit push-to-talk.

---

## Privacy

All processing is **local**. No cloud service is required to run.

| Data                                | Retention                           |
| ----------------------------------- | ----------------------------------- |
| Detailed sensor observations        | 90 days                             |
| Delivery jobs and technical records | 30 days                             |
| Journal summaries                   | up to 2 years (default)             |
| Weekly summary figures              | 2 years                             |
| Accounts and audit log              | until account or household deletion |
| Camera alert snapshots              | 24 hours, excluded from backups     |
| Video calls and audio               | never recorded                      |

Details: [docs/privacy.md](docs/privacy.md). This engineering policy supports privacy by design but is neither legal advice nor a GDPR certification.

---

## Hardware

| Item     | Recommendation                                                                                                   |
| -------- | ---------------------------------------------------------------------------------------------------------------- |
| Hub      | **Raspberry Pi 4 with 8 GB RAM** (recommended), or Pi 5 8 GB, **or** Ubuntu 24.04 AMD64 / ARM64 server with 8 GB |
| Storage  | 32 GB minimum; USB SSD or NVMe (Pi 5) recommended                                                                |
| Radio    | USB Zigbee adapter (Sonoff, SMLIGHT, ConBee, ZiGate…) — optional                                                 |
| Sensors  | Motion, contact, temperature/humidity, water leak, smoke, smart plug, SOS button…                                |
| Lighting | Optional: Zigbee strip or bulb for the night path (Innr FL 230 C documented)                                     |
| Screen   | Any TV over HDMI or DisplayPort; USB webcam with microphone for two-way calls                                    |
| Cameras  | Optional: any local RTSP / ONVIF camera                                                                          |

---

## Installation

### Raspberry Pi 4 / 5 (recommended)

1. Install [Raspberry Pi Imager](https://www.raspberrypi.com/software/).
2. Choose **Use custom** and the `elise-os-…img.xz` image from the [latest release](https://github.com/Elise-OS/EliseOS/releases/latest).
3. In Imager’s settings, set the hostname `elise`, your Wi-Fi, country and time zone. For SSH, choose public-key authentication: the image has no default password.
4. Write the image, insert the storage and boot the Pi.
5. Open **http://elise.local** (or the Élise app on the same Wi-Fi): the “Preparing Élise” page tracks the setup, then opens the assistant that creates the administrator account.
6. Pair Tailscale from the assistant: the TV, Chromium, Jitsi and camera/microphone permissions are configured automatically.

The Zigbee adapter can be plugged in before or after: Élise detects it and picks the right driver.

### Ubuntu Server 24.04

```bash
curl -fsSL https://github.com/Elise-OS/EliseOS/releases/latest/download/install-elise.sh | sudo bash
```

The installer checks the machine, installs Docker, Tailscale and Avahi, verifies the signed release manifest, pulls the images for your architecture and waits until every service is healthy. An existing installation, its secrets and data are preserved.

### Admin commands

```bash
elise status      # service status
elise logs        # logs
elise update      # update (with automatic rollback)
elise backup      # encrypted backup
elise restore /var/lib/elise/backups/elise-YYYY.tar.age --confirm
elise uninstall   # keeps data; --purge deletes everything
```

Every release publishes the flashable image, its checksums and signatures, the Raspberry Pi Imager catalogue, the installer, the Android APK and a digest-pinned container manifest. Full guide (French): [docs/installation.md](docs/installation.md).

---

## Remote access and mobile app

**Remote access.** Élise is never published on the Internet. The family reaches the hub through its private [Tailscale](https://tailscale.com) network, on a dedicated HTTPS port. It is enabled in four steps from Settings; see [docs/acces-distant-prive.md](docs/acces-distant-prive.md).

**“Élise OS – Companion” mobile app.** Available on **iPhone and iPad (App Store)** and **Android** (APK attached to every release). It discovers the hub on the local network (`_elise._tcp.local`), verifies its identity, receives push notifications, and lets you video-call the resident or send photos to the TV.

---

## Development

### Requirements

- Docker Engine 23+ with Docker Compose
- Node.js 22 to 26 and pnpm 11
- Python 3.12+ (AI service)

### Run the full stack

```bash
cp .env.example .env
docker compose up -d
```

Without Zigbee hardware, start only the core:

```bash
docker compose up -d bootstrap postgres mosquitto ai api worker dashboard
```

Open **http://localhost:8080**. On a fresh install, a local three-step assistant creates the first administrator account (reachable only from the local network). PostgreSQL, MQTT, AI and session secrets are generated on first start into a private Docker volume.

> `ELISE_DEMO_MODE=true` enables a V0 demo account (`paul@elise.local` / `Elise-Demo-2026!`), for development only.

On Raspberry Pi, enable mobile discovery with the appliance overlay:

```bash
docker compose -f compose.yaml -f compose.raspberry.yaml up -d
```

To detect the Zigbee adapter and write its configuration:

```bash
pnpm zigbee:detect
```

### Working on the code

```bash
pnpm install
pnpm db:generate
pnpm dev          # every app in parallel
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

### Offline demo

The caregiver space ships a complete demo mode with no server or network (in-memory mocked API, frozen clock):

```bash
pnpm --filter @elise/dashboard exec vite --mode demo
```

The scenario lives in `apps/dashboard/src/demo/`. `bash scripts/build-landing-demo.sh` publishes the demo into the `eliselanding` site.

### Develop on a Mac, test on a NAS

Docker is not needed on the Mac: the source is synced and built on a NAS reached over Tailscale.

```bash
cp config/nas-deploy.env.example config/nas-deploy.env
pnpm deploy:nas               # rebuilds ai, api, worker and dashboard
pnpm deploy:nas --dashboard   # fast path for visual changes
pnpm deploy:nas --dry-run     # preview without changing anything
bash scripts/dev-dashboard.sh # local Vite, API on the NAS
```

Deployment preserves the NAS `.env`, volumes, secrets and backups. See [README-NAS.md](README-NAS.md) (French).

### Raspberry Pi image

```bash
pnpm pi:image   # build the image
pnpm pi:flash   # write the last built image to a card
```

### Continuous integration

Every push runs `format:check`, `lint`, `typecheck`, `test` and `build` across the monorepo, `ruff` and `pytest` on the AI service, the distribution tests and `compose.yaml` validation. Releases are published by [`release.yml`](.github/workflows/release.yml); the Android APK by [`mobile-android-build.yml`](.github/workflows/mobile-android-build.yml).

---

## Repository layout

```text
.
├── apps/
│   ├── api/          Élise Core — NestJS, Prisma, REST + SSE (alerts, sensors, household, cameras, screen…)
│   ├── worker/       Outbox processing, notifications, deferred jobs
│   ├── ai/           Python FastAPI explainable anomaly detection service
│   ├── dashboard/    Caregiver space and TV screen — React 19, Vite, Tailwind (+ demo mode)
│   └── mobile/       Expo / React Native app for iOS and Android
├── packages/
│   ├── contracts/    Schemas and types shared by the API and clients
│   ├── ui/           Shared React components
│   ├── mqtt/         MQTT client and normalized topics
│   ├── ai-client/    Typed AI service client
│   ├── config/       Configuration loading and validation
│   └── shared/       Common utilities
├── appliance/        Raspberry Pi image: first boot, screen, update and remote-access agents
├── install/          Ubuntu installer and the `elise` command
├── docker/           Dockerfiles and service configuration
├── scripts/          NAS deployment, backup, Zigbee detection, image build…
├── docs/             Architecture, ADRs, installation, privacy, cameras, TV screen
├── eliselanding/     Public website (Astro + Starlight submodule)
└── compose*.yaml     Docker stack (base, Raspberry Pi, release, maintenance)
```

---

## Tech stack

| Area            | Technologies                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------- |
| API             | NestJS 11, Prisma 6, PostgreSQL 18, Server-Sent Events                                        |
| Interfaces      | React 19, Vite 7, Tailwind CSS 4                                                              |
| Mobile          | Expo 54, React Native 0.81, Expo Router                                                       |
| AI              | Python 3.12, FastAPI, scikit-learn (Isolation Forest)                                         |
| Home automation | Home Assistant 2026.7, Zigbee2MQTT 2.13, Mosquitto 2                                          |
| Media           | go2rtc (WebRTC), Jitsi (self-hosted video calls)                                              |
| Infrastructure  | Docker Compose, Tailscale, Avahi (mDNS), Ubuntu 24.04                                         |
| Tooling         | pnpm 11, Turborepo, TypeScript 5.8, Vitest, ESLint, Prettier, Ruff, Pytest, Husky, Commitlint |

---

## Documentation

| Topic                                     | Link                                                            |
| ----------------------------------------- | --------------------------------------------------------------- |
| Raspberry Pi and Ubuntu installation (FR) | [docs/installation.md](docs/installation.md)                    |
| Private remote access (FR)                | [docs/acces-distant-prive.md](docs/acces-distant-prive.md)      |
| Resident screen and calls (FR)            | [docs/ecran-resident.md](docs/ecran-resident.md)                |
| Architecture and invariants               | [docs/architecture.md](docs/architecture.md)                    |
| Architecture decision records             | [docs/adr](docs/adr)                                            |
| Development, secrets, backups             | [docs/development.md](docs/development.md)                      |
| Privacy and retention                     | [docs/privacy.md](docs/privacy.md)                              |
| Cameras                                   | [docs/cameras.md](docs/cameras.md)                              |
| Heatwave mode (in French)                 | [docs/mode-canicule.md](docs/mode-canicule.md)                  |
| Weekly summary (in French)                | [docs/bilan-de-la-semaine.md](docs/bilan-de-la-semaine.md)      |
| Night path lighting (FR)                  | [docs/chemin-lumineux.md](docs/chemin-lumineux.md)              |
| NAS deployment (FR)                       | [README-NAS.md](README-NAS.md)                                  |
| Full user documentation                   | [eliseos.paulbreton.dev/en](https://eliseos.paulbreton.dev/en/) |

---

## Contributing, security and license

- **Contributing**: read [CONTRIBUTING.md](CONTRIBUTING.md). Any structural, privacy or security change starts with an ADR. Commits follow [Conventional Commits](https://www.conventionalcommits.org/).
- **Security**: never disclose a vulnerability in a public issue; follow [SECURITY.md](SECURITY.md).
- **License**: [Élise OS License 1.0](LICENSE). The source code is public and use is free of charge for families. Versions up to 0.1.44 remain under AGPL-3.0. © 2026 Paul Breton and the Élise OS contributors. See the [legal notice](NOTICE.md).
- **Installers, associations, organisations**: you need a professional license, included with each Élise box supplied by Paul Breton. Read [COMMERCIAL.md](COMMERCIAL.md).
- **Name and logo**: the code license does not cover the name “Élise OS” or the logo; read [TRADEMARK.md](TRADEMARK.md).

<div align="center">
<sub>Made with care, for Élise and for every family looking after a loved one.</sub>

<a href="https://buymeacoffee.com/drsamourai">☕ Élise OS is free for families: you can support its development on Buy Me a Coffee.</a>
</div>
