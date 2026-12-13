# Index Lens: site

Next.js static export (TypeScript, React, d3). It reads the JSON in
`public/data/`, produced by [`../pipeline`](../pipeline).

```bash
npm ci
npm run dev        # http://localhost:3000
npm run build      # static site in out/ (set NEXT_PUBLIC_BASE_PATH for a sub-path)
npm run typecheck && npm run lint
```

See the [main README](../README.md) for the project overview, data sources and licenses.
