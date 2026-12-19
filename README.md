# RouteShield — Weather-Aware Truck Routing

**Live Application:** [https://route-shield-teal.vercel.app/](https://route-shield-teal.vercel.app/)

RouteShield is a full-stack, global weather-aware truck routing platform that helps drivers and dispatchers compare up to 3 truck route alternatives, evaluate checkpoint weather risk at estimated arrival times (ETAs), and visualize a 0–48 hour corridor weather forecast on an interactive dark world map.

## Screenshots

### World Map Overview
![RouteShield World Overview](docs/screenshots/world-overview.png)

### International Routing & Weather Heatmap (Coimbatore → Chennai)
![RouteShield India Heatmap](docs/screenshots/india-heatmap.png)

### Route Comparison (Chicago → Indianapolis)
![RouteShield Route Comparison](docs/screenshots/route-comparison.png)

### Mobile Layout
![RouteShield Mobile](docs/screenshots/mobile.png)

## Features
- **Global Base Map (OpenFreeMap Dark + Leaflet Fallback):** Full-world single-copy dark vector map (`https://tiles.openfreemap.org/styles/dark`) with country/state borders, highways, road numbers, progressive zoom labels, and a compact **World view** button. Automatically falls back to a dark-filtered OpenStreetMap Leaflet 2D renderer (`?map=fallback`) if WebGL2 is unavailable.
- **International Truck Routing & Autocomplete:** Global TomTom Search & Routing (`maxAlternatives=2`) supporting international cities, towns, addresses, and `lat, lon` coordinates, with automatic origin IANA timezone detection (`tz-lookup`, including `IST` for India) and DST-aware departure conversion.
- **Global Metric / Imperial Unit Conversion:** Compact `IMP | MET` toggle (`mi / lb / mph / in/hr` ↔ `km / kg / km/h / mm/hr`) persisted in `localStorage` across route cards, checkpoints, legends, and inputs.
- **ETA-Matched Checkpoint Sampling:** Interpolates checkpoints every `10`, `25`, or `50` miles (`16`, `40`, `80 km`) along route geometry using TomTom cumulative travel-time waypoints.
- **Weather & Load-Weight Risk Engine:** Evaluates wind speed, rain, and snowfall at each checkpoint's ETA, applying truck load-weight escalation rules and strict `Unknown` handling for missing or out-of-range forecasts.
- **Resilient Dual-Provider Weather Architecture:** Uses **Open-Meteo** as primary and automatically falls back to **WeatherAPI.com** on `HTTP 429` quota exhaustion (with a 30-minute cooldown and 15-minute coordinate caching).
- **Interactive 0–48h Weather Heatmap:** Continuous bilinear-interpolated corridor weather layer (Wind, Rain, Snow, or Hide) below routes and markers, with play/pause animation and manual scrubbing without extra API calls.

## Technology Stack
- **Frontend:** React, TypeScript, Vite, Tailwind CSS, MapLibre GL JS, Leaflet (2D fallback), `tz-lookup`, Axios, Lucide React
- **Backend:** Django, Django REST Framework, django-cors-headers, python-dotenv, requests, Gunicorn, WhiteNoise
- **APIs:** TomTom Search & Routing API, Open-Meteo Forecast API, WeatherAPI.com Forecast API, OpenFreeMap Vector Tiles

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

## Testing Results
- **Backend Unit & Validation Matrix Tests (`manage.py test api`):** `25/25` passed (`0.055s`), covering risk boundaries, load-weight overrides, `Unknown` weather handling, suppressed recommendations, checkpoint/ETA math (`10/25/50` mi), and 30+ invalid/valid input combinations.
- **Frontend Lint (`npm run lint`):** `0` warnings, `0` errors (`oxlint`).
- **Frontend Production Build (`npm run build`):** Passed (`tsc -b && vite build`).

## Deployment
See [DEPLOYMENT.md](DEPLOYMENT.md) for Render (backend) and Vercel (frontend) hosting instructions and required environment variables.

## Known Limitations
- **Mixed Precipitation Estimation (WeatherAPI Fallback):** WeatherAPI.com reports total `precip_in` and `snow_cm`; during mixed rain/snow events, rainfall is estimated by subtracting a 10:1 snow-to-liquid equivalent from `precip_in`.
- **Free Hosting Cold Starts:** Render's free tier spins down after inactivity, which can add ~30–50 seconds to the first API request after an idle period.
- **In-Memory Weather Cache:** Uses Django's `LocMemCache` (15-minute TTL per rounded coordinate); multi-worker deployments benefit from a shared cache backend (e.g., Redis).
