# Route Animator

A Next.js app that animates great-circle routes between any two locations on earth.

## Features

- 🌍 Geocode any location (city, landmark, address) using OpenStreetMap Nominatim
- 🗺️ Real interactive map via Leaflet + OpenStreetMap tiles
- ✈️ Animated route drawing along the great-circle (shortest) path
- 📊 Stats: distance, compass bearing, coordinates
- 🕓 Recent route history with one-click replay
- Dark UI sidebar + map canvas layout

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Run development server
npm run dev

# 3. Open in browser
open http://localhost:3000
```

## Build for production

```bash
npm run build
npm start
```

## Tech Stack

- **Next.js 14** (App Router)
- **TypeScript**
- **Tailwind CSS**
- **Leaflet** (via CDN, loaded client-side)
- **OpenStreetMap Nominatim** for geocoding (no API key needed)
- **OpenStreetMap** tiles for the base map

## Usage

1. Enter a starting location in the **Point A** field
2. Enter a destination in the **Point B** field
3. Press **Animate Route** or hit Enter
4. Watch the route draw itself on the map!

## Notes

- The route follows the **great-circle** path (shortest distance on a sphere), not road directions
- Geocoding uses the free Nominatim API — be respectful of usage limits
- No API keys required
