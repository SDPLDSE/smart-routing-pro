
Smart Routing Pro — 3D Fleet Optimizer (Vite + React + MapLibre GL JS)
A next-generation, client-side fleet routing & 3D GIS command center built for GitHub Pages with strict Local/Self-Hosted OSRM support (zero public OSRM calls).

Highlights
3D WebGL2 Vector Maps (MapLibre GL JS): Smooth pitch/tilt (up to 60°), rotation, Dark Command / Liberty 3D Buildings / Positron Light / Esri Satellite styles, and 3D extruded High-Value Customer Pillars + Depot HQ Tower.

Live Animated Route Graphics: Multi-pass neon road polylines, crisp casing, animated 60fps vehicle pulse beacons traveling along road geometry, hover focus highlighting, and per-segment km pills.

Strict Local / Self-Hosted OSRM: Defaults to http://127.0.0.1:5001 (matching your E:\\osrm MLD Docker setup). Configurable in Server Settings. Never calls router.project-osrm.org. Gracefully falls back to Haversine × 1.3 estimates when offline (clearly tagged).

Separate Branch (BRN) Sheet Upload: Upload your BRN sheet (.xlsx/.xls/.csv) containing Branch Name, Latitude, and Longitude (plus optional Branch Code), then select the active depot. Also includes a sample BRN template download and automatic fallback detection if a store sheet includes a BRN row.

Default 15 Vehicles + Channel Matrix: Starts at 15 vehicles (user editable), with Max Bills per vehicle (default 35), editable/swappable vehicle names (V1–V15 + Custom), and LM / W / S / Other channel mapping.

Closed-Loop Round-Trip Optimization: Micro-cluster grouping (200 m) → Capacity & channel-constrained Balanced K-Means++ → Asymmetric Round-Trip TSP (BRN → Stops → BRN) using Nearest Neighbor + 2-opt + Or-opt in exact meters (zero unit bugs).

Interactive Editing: Polygon Lasso bulk transfer directly on the 3D map, single-store reassignment, Delete + Undo recovery table, manual stop reordering, Add Vehicle, and live Flag Amount Threshold (default 50,000).

Complete Export & Serverless Driver Sharing:

Optimized Routes Excel (Network_Mapping_DD-MM-YYYY.xlsx)

Vehicle Summary Excel (Network_Mapping_Summary_DD-MM-YYYY.xlsx)

LEAP Import Excel (Network_Mapping_LEAP_DD-MM-YYYY.xlsx, all 28 Kerala branch codes included & deduped)

Combined 3-sheet Workbook

Summary Table PNG capture

Serverless Driver View (#/driver?data=...) with local QR code, live GPS watchPosition, speed, Completed check-off, and Google Maps navigation

WhatsApp formatted report share + JSON session Save/Load

Quick Start (Local Development)
Bash
npm install
npm run dev
Deploy to GitHub Pages
Push this project folder to a GitHub repository (.gitignore already excludes *.osrm*, *.pbf, and *.7z).

In GitHub → Settings → Pages → Build and deployment, set Source to GitHub Actions.

Every push to main automatically runs npm run build and deploys ./dist.

Run Your Local OSRM Server
See osrm-server/README.md for Docker Compose, Windows .bat, and Cloudflare Tunnel instructions.