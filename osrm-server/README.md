# Running Your Local OSRM Server (`E:\\osrm`)

Your preprocessed `map.osrm.*` MLD graph contains **27 runtime files totaling ~1.85 GB** (with 8 files over GitHub's 100 MB per-file push limit). GitHub Pages only hosts static web files and cannot execute the C++ `osrm-routed` binary.

## Option A — Local PC (Fastest, Free)
1. Install Docker Desktop on Windows.
2. Double-click `start-osrm.bat` (or run `docker compose up -d` inside `osrm-server/`).
3. Your local routing engine is live at:
   `http://127.0.0.1:5001`
4. Smart Routing Pro connects to `http://127.0.0.1:5001` automatically — zero public OSRM calls!

## Option B — Access From Mobile / Other PCs (HTTPS Tunnel)
If you open your GitHub Pages app on mobile drivers' phones or office PCs, `127.0.0.1:5001` only reaches the PC running Docker. Expose it securely over HTTPS using **Cloudflare Tunnel**:
```bash
cloudflared tunnel --url http://127.0.0.1:5001
```
Paste the generated `https://xxxx.trycloudflare.com` URL (or your permanent custom subdomain like `https://osrm.yourdomain.com`) into **Settings → Local / Self-Hosted OSRM URL** inside Smart Routing Pro.

Option C — Store osrm.7z on GitHub Releases (Backup / Portability)
Do NOT git push map.osrm*, map.pbf, or osrm.7z — GitHub will block any file > 100 MB. Instead, upload osrm.7z (746 MB) as a GitHub Release Asset (GitHub allows up to 2 GB per release asset) so you can download and extract it on any new machine or VPS.