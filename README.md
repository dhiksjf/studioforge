# StudioForge: GoldSrc MDL converter

Converts 3D models to Half-Life / Counter-Strike 1.6 `.mdl` (IDST v10) in the browser. Files are never uploaded.

## Pages
- `/` converter, MDL inspector, batch conversion, history
- `/control-room` admin: pause, pricing, free tokens, redeem codes, devices, activity, CSV export

## Environment
| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `ADMIN_PASSWORD` | Initial control-room password. A password changed in the UI replaces it |
| `ADMIN_SECRET` | Session signing secret (generated and stored in the database if unset) |
| `COOKIE_SECURE` | `true` to mark the device cookie Secure on HTTPS |

## Deploy
```
npm ci
npx drizzle-kit push      # uses drizzle.config.json; point it at your database
npm run build && npm start
```

## Known limit
Compilation runs on the visitor's machine, so tokens are a soft gate: someone who modifies the
client code can convert without spending them. Do not rely on them to protect paid value.
