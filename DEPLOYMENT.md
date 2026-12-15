# RouteShield Deployment Guide

RouteShield consists of a **Django + DRF** backend (deployed on **Render**) and a **React + Vite** frontend (deployed on **Vercel**).

---

## 1. Backend Deployment (Render)

1. Connect your GitHub repository to Render and use `render.yaml` (or create a **Web Service** with **Root Directory**: `backend`).
2. **Build Command:**
   ```bash
   pip install -r requirements.txt && python manage.py collectstatic --noinput
   ```
3. **Start Command:**
   ```bash
   gunicorn config.wsgi:application --bind 0.0.0.0:$PORT --workers 2 --timeout 60
   ```
4. **Health Check Path:** `/api/health/`
5. **Required Environment Variables:**
   - `TOMTOM_API_KEY`: Your TomTom API key (kept strictly server-side).
   - `DJANGO_SECRET_KEY`: A long random secret key (auto-generated if using `render.yaml`).
   - `DJANGO_DEBUG`: `False`
   - `DJANGO_ALLOWED_HOSTS`: Your Render domain, e.g. `routeshield-backend.onrender.com`
   - `CORS_ALLOWED_ORIGINS`: Your Vercel frontend URL, e.g. `https://routeshield.vercel.app`
   - `DRF_ANON_THROTTLE_RATE`: `60/minute` (optional override)
   - `DJANGO_SECURE_HSTS_SECONDS`: `0` by default; set to `31536000` (1 year) once HTTPS is confirmed on your production domain.

---

## 2. Frontend Deployment (Vercel)

1. Import the GitHub repository into Vercel and set **Root Directory** to `frontend`.
2. **Framework Preset:** Vite
3. **Build Command:** `npm run build`
4. **Output Directory:** `dist`
5. **Required Environment Variables:**
   - `VITE_API_BASE_URL`: Your Render backend API URL, e.g. `https://routeshield-backend.onrender.com/api`
6. `frontend/vercel.json` is included for SPA fallback routing.
