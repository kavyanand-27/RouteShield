# RouteShield — Weather-Aware Truck Routing

RouteShield is a full-stack weather-aware truck routing platform that helps drivers and dispatchers compare up to 3 truck route alternatives, evaluate checkpoint weather risk at estimated arrival times (ETAs), and visualize a 0–48 hour corridor weather forecast on an interactive dark map.

## Features
- **Multi-Route Truck Comparison:** Fetches up to 3 distinct truck routes (`maxAlternatives=2`) via TomTom Routing API with distance, duration, and GeoJSON geometry.
- **ETA-Matched Checkpoint Sampling:** Interpolates checkpoints every `10`, `25`, or `50` miles along the actual route geometry using TomTom cumulative travel-time waypoints and origin IANA timezone resolution.
- **Weather & Load-Weight Risk Engine:** Evaluates wind speed (`mph`), rain (`in/hr`), and snow (`in/hr`) at each checkpoint's ETA using Open-Meteo hourly forecasts, applying truck load-weight escalation rules.
- **Route Recommendation Engine:** Excludes `No Travel` routes and ranks remaining options by fewest Severe miles, fewest High miles, lowest distance-weighted average risk, and shortest travel time.
- **Interactive 0–48h Weather Heatmap:** Renders a continuous bilinear-interpolated corridor weather layer (Wind, Rain, Snow, or Hide) below routes and markers, with play/pause animation and manual scrubbing without extra API calls.
- **Responsive UI:** Full-viewport MapLibre GL JS dark map with a floating right-side trip planner on desktop and a collapsible bottom sheet on mobile.

## Technology Stack
- **Frontend:** React, TypeScript, Vite, Tailwind CSS, MapLibre GL JS, Axios, Lucide React
- **Backend:** Django, Django REST Framework, django-cors-headers, python-dotenv, requests, Gunicorn, WhiteNoise
- **APIs:** TomTom Search & Routing API, Open-Meteo Forecast API

## Architecture
- `frontend/` — React + Vite + TypeScript SPA consuming the Django REST API via `VITE_API_BASE_URL`.
- `backend/` — Django + DRF modular services (`routing.py`, `checkpoints.py`, `weather.py`, `risk.py`, `recommendation.py`, `heatmap.py`). TomTom credentials remain strictly server-side.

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
2. Rank remaining routes in priority order:
   1. Fewest Severe miles
   2. Fewest High miles
   3. Lowest distance-weighted average risk (penalizing `Unknown` forecast miles so missing data never beats verified routes)
   4. Shortest travel time
3. If all routes are blocked, advise **No Travel**.

## Local Installation

### Backend
```bash
cd backend
python -m venv venv
# Windows: .\venv\Scripts\activate  |  macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Add your TOMTOM_API_KEY to backend/.env
python manage.py runserver 127.0.0.1:8000
```

### Frontend
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

## Environment Configuration
- **Backend (`backend/.env.example`):** `TOMTOM_API_KEY`, `DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `DJANGO_ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, `DRF_ANON_THROTTLE_RATE`
- **Frontend (`frontend/.env.example`):** `VITE_API_BASE_URL`

## API Endpoints
See [backend/API.md](backend/API.md) for full request/response schemas:
- `GET /api/health/` — Service health check
- `GET /api/geocode/?q=...` — Location autocomplete/geocoding
- `POST /api/routes/` — Truck route comparison, checkpoints, ETAs, weather, and risk recommendation
- `POST /api/weather/heatmap/` — 49-frame (0–48h) corridor weather grid

## Testing
```bash
# Backend unit tests
cd backend
python manage.py test api

# Frontend lint & production build
cd frontend
npm run lint
npm run build
```

## Known Limitations
- **In-memory weather cache:** Local development uses Django's `LocMemCache` (15-minute TTL per rounded coordinate); multi-worker production deployments benefit from a shared cache backend (e.g., Redis) for cross-worker cache hits.
- **TomTom upstream latency:** `POST /api/routes/` typically takes ~5–8 seconds depending on TomTom truck routing response time.
