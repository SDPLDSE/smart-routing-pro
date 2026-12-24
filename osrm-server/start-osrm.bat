@echo off
title Smart Routing Local OSRM Server (Port 5001)
echo Starting Local OSRM MLD Server from E:\osrm on http://127.0.0.1:5001 ...
docker run --rm -t -p 5001:5000 -v "E:\osrm:/data:ro" ghcr.io/project-osrm/osrm-backend:latest osrm-routed --algorithm mld --max-table-size 200 --max-viaroute-size 200 --threads 4 /data/map.osrm
pause