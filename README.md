# STARFALL — Mobile-first Next.js game

This is a touch-first solo arcade shooter designed primarily for smartphones.

## Gameplay
- Drag your ship with one finger
- Auto-fire
- Dodge enemies and projectiles
- EMP pulse button clears danger
- Boss fight every 4 sectors
- Combo multiplier
- Pickups: credits, repair, rapid fire
- Permanent upgrades
- Haptic vibration on supported phones
- Local high score and credits

## No database
Everything is stored locally in the browser with `localStorage`.
MongoDB is not required.

## Run locally
```powershell
npm install
npm run dev
```

Open:
http://localhost:3000

For smartphone testing on the same Wi-Fi:
1. Run `npm run dev -- -H 0.0.0.0`
2. Find your PC IPv4 address with `ipconfig`
3. On your phone open `http://YOUR-PC-IP:3000`

Windows Firewall may ask you to allow Node.js on private networks.

## Netlify
Push the project to GitHub and import it in Netlify.
Build command: `npm run build`

Next.js is detected automatically.
