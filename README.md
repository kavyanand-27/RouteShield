# RouteShield — Weather-Aware Truck Routing

**Live Application:** [https://route-shield-teal.vercel.app/](https://route-shield-teal.vercel.app/)

RouteShield is a full-stack weather-aware truck routing platform that helps drivers and dispatchers compare up to 3 truck route alternatives, evaluate checkpoint weather risk at estimated arrival times (ETAs), and visualize a 0–48 hour corridor weather forecast on an interactive dark map.

## Screenshots

### Desktop
![RouteShield Desktop](docs/screenshots/desktop.png)

### Mobile
![RouteShield Mobile](docs/screenshots/mobile.png)

## Features
- **Multi-Route Truck Comparison:** Fetches up to 3 distinct truck routes (`maxAlternatives=2`) via TomTom Routing API with distance, duration, and GeoJSON geometry.
- **ETA-Matched Checkpoint Sampling:** Interpolates checkpoints every `10`, `25`, or `50` miles along the actual route geometry using TomTom cumulative travel-time waypoints and origin IANA timezone resolution.
- **Weather & Load-Weight Risk Engine:** Evaluates wind speed (`mph`), rain (`in/hr`), and snow (`in/hr`) at each checkpoint's ETA, applying truck load-weight escalation rules.
- **Resilient Dual-Provider Weather Architecture:** Uses **Open-Meteo** as primary and automatically falls back to **WeatherAPI.com** on `HTTP 429` quota exhaustion (with a 30-minute cooldown and 15-minute coordinate caching).
- **Route Recommendation Engine:** Excludes `No Travel` routes and ranks remaining options by fewest Severe miles, fewest High miles, lowest distance-weighted average risk, and shortest travel time.
- **Interactive 0–48h Weather Heatmap:** Renders a continuous bilinear-interpolated corridor weather layer (Wind, Rain, Snow, or Hide) below routes and markers, with play/pause animation and manual scrubbing without extra API calls.
- **MapLibre Primary + Leaflet 2D Fallback:** Uses MapLibre GL JS with bundled worker support, automatically falling back to a dark-filtered OpenStreetMap Leaflet 2D renderer (`?map=fallback`) if WebGL2 is unavailable.

## Technology Stack
- **Frontend:** React, TypeScript, Vite, Tailwind CSS, MapLibre GL JS, Leaflet (2D fallback), Axios, Lucide React
- **Backend:** Django, Django REST Framework, django-cors-headers, python-dotenv, requests, Gunicorn, WhiteNoise
- **APIs:** TomTom Search & Routing API, Open-Meteo Forecast API, WeatherAPI.com Forecast API

## Weather Risk & Load Rules
| Condition | Low | Moderate | High | Severe | No Travel |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Wind** | `< 25 mph` | `25–34 mph` | `35–44 mph` | `45–54 mph` | `>= 55 mph` |
| **Rain** | `< 0.10 in/hr` | `0.10–0.25 in/hr` | `0.25–0.50 in/hr` | `0.50–1.00 in/hr` | `> 1.00 in/hr` |
| **Snow** | `< 0.5 in/hr` | `0.5–1.0 in/hr` | `1.0–2.0 in/hr` | `2.0–3.0 in/hr` | `> 3.0 in/hr` |

**Load-Weight Escalation:**
- `>= 55 mph` → **No Travel** for any load
- `45–54 mph` + `> 30,000 lb` → **No Travel**
- `35–44 mph` + `> 40,000 lb` → **Severe**

## Route Recommendation Algorithm
1. Exclude any route containing `No Travel` conditions.
2. Suppress recommendation if all eligible routes have completely unavailable weather (`Unknown`).
3. Rank remaining routes in priority order:
   1. Fewest Severe miles
   2. Fewest High miles
   3. Fewest Unknown forecast miles
   4. Lowest distance-weighted average risk
   5. Shortest travel time
4. If all routes are blocked, advise **No Travel**.

## Testing Results
- **Backend Unit Tests (`manage.py test api`):** `16/16` passed (`0.041s`), covering risk boundaries, load-weight overrides, `Unknown` weather handling (missing individual fields & out-of-range ETAs), suppressed recommendations, checkpoint/ETA math (`10/25/50` mi), and API input validation.
- **Frontend Lint (`npm run lint`):** `0` warnings, `0` errors (`oxlint`).
- **Frontend Production Build (`npm run build`):** Passed (`tsc -b && vite build` in `2.06s`).
- **Live Deployment:** Verified on Vercel (`https://route-shield-teal.vercel.app/`) and Render (`https://routeshield-backend-bef4.onrender.com`).

## Deployment
See [DEPLOYMENT.md](DEPLOYMENT.md) for full Render (backend) and Vercel (frontend) hosting instructions and required environment variables.

## Known Limitations
- **Mixed Precipitation Estimation (WeatherAPI Fallback):** WeatherAPI.com reports total `precip_in` and `snow_cm`; during mixed rain/snow events (`will_it_rain == 1` and `snow_cm > 0`), rainfall is estimated by subtracting a 10:1 snow-to-liquid equivalent from `precip_in`.
- **Free Hosting Cold Starts:** Render's free tier spins down after inactivity, which can add ~30–50 seconds to the first API request after an idle period.
- **In-Memory Weather Cache:** Uses Django's `LocMemCache` (15-minute TTL per rounded coordinate); multi-worker deployments benefit from a shared cache backend (e.g., Redis).
