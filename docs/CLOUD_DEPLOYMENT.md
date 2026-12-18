# Evercare Autozone POS — Cloud Hosting & Deployment Guide

This guide explains how to host the unified Evercare Autozone POS system (React PWA + Java 21 Spring Boot API + Managed PostgreSQL 17) so Windows POS and Android mobile devices share one central database from anywhere.

> **Important:** Do not create paid cloud resources or switch production traffic without explicit owner approval.

---

## 1. Recommended Hosting Options & Cost Comparison

### Option A: Render + Neon PostgreSQL (Recommended Low-Cost / Free-Tier Start)
| Component | Provider | Free Tier & Limitations | Paid Tier (Recommended for Production) |
|---|---|---|---|
| **Managed PostgreSQL 17** | **Neon** (`neon.tech`) | Free: 0.5 GB storage, 100 compute-hours/month, auto-suspends after 5 min idle (1–2s cold wake), point-in-time restore 24h | Launch (~$19/mo): always-on compute, 10 GB storage, 7-day PITR backups |
| **Java 21 Spring Boot + React PWA** | **Render** (`render.com`) | Free Web Service: 512 MB RAM, spins down after 15 min idle (30–50s cold start) | Starter ($7/mo): always-on 512 MB–2 GB RAM, zero cold starts, automatic HTTPS |

### Option B: Railway (`railway.app`) — Single-Dashboard Deployment
- **Cost:** $5/month Hobby plan (includes $5 usage credit; typical small POS usage ~$7–$12/mo total for PostgreSQL + Java 21 service).
- **Pros:** Always-on (no cold starts), private networking between Spring Boot and PostgreSQL, automated daily backups.

### Option C: Cloudflare Pages (Frontend PWA) + Render/Railway (Backend + DB)
- **Cloudflare Pages:** Free unlimited bandwidth, global CDN, automatic HTTPS for `frontend/dist`.
- Set `VITE_API_BASE_URL=https://api.your-domain.com` when building `frontend/`, and set `CORS_ALLOWED_ORIGINS=https://pos.your-domain.com` on the backend.

---

## 2. Required Backend Environment Variables (`SPRING_PROFILES_ACTIVE=cloud`)

Never commit secrets to GitHub or frontend code. Configure these in your cloud host's secret manager:

| Variable | Example / Description |
|---|---|
| `SPRING_PROFILES_ACTIVE` | `cloud` |
| `DB_URL` | `jdbc:postgresql://<private-host>:5432/autospare_pos?sslmode=require` |
| `DB_USERNAME` | Managed Postgres user |
| `DB_PASSWORD` | Managed Postgres password |
| `JWT_SECRET` | 64+ character random hex/base64 secret |
| `JWT_EXPIRATION_MINUTES` | `480` |
| `CORS_ALLOWED_ORIGINS` | `https://your-pwa-domain.com` (comma-separated) |
| `DB_POOL_MAX` | `10` |

---

## 3. Build & Deploy Backend + Frontend Together

1. Build the unified Spring Boot JAR (bundles the React PWA into `BOOT-INF/classes/static`):
   ```powershell
   cd frontend
   npm ci
   npm run build
   cd ..\backend
   mvn -Pwith-frontend -DskipTests package
   ```
2. Deploy `backend/Dockerfile` (or JAR directly) with `SPRING_PROFILES_ACTIVE=cloud`.
3. Verify health endpoint:
   `GET https://<your-cloud-domain>/actuator/health` → `{"status":"UP"}`.

---

## 4. Connecting Windows POS to Cloud API

1. On the Windows POS machine, set `EVERCARE_CLOUD_API_URL=https://<your-cloud-domain>` or set `"cloudApiUrl": "https://<your-cloud-domain>"` in `%APPDATA%\Evercare Autozone\config.json`.
2. Local PostgreSQL and Backup & Restore remain intact on the primary machine.
