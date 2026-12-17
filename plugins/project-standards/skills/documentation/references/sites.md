# Documentation sites

- Astro with Starlight, on current versions. Keep `docs/` as the source and
  link it into the site as `src/content/docs`, so pages read well on the
  repository too. When the site is secondary to the product, keep it in `site/`
  with its own lockfile.
- Theme through one `customCss` file that maps design tokens to Starlight's
  variables. Never write colors into pages or components.
- Add `starlight-llms-txt`. Place `astro-mermaid` before `starlight` in the
  integrations list.
- **A homepage with `template: splash` shows no sidebar.** Any link a visitor
  needs from there goes in `hero.actions`.
- `npm ci && npm run build` passes in CI, with an internal link check.
- **Publish on release only**, so the site describes the released version. The
  deploy job runs after the release is published, uses the `github-pages`
  environment and the concurrency group `pages`, and does not cancel a running
  deploy. Merging to `main` builds the site but does not deploy it.

## Accessibility

- AA contrast in light and dark. Check accent colors on light backgrounds.
- A visible `:focus-visible` style, and no motion under
  `prefers-reduced-motion`.
- `role="img"` with a title for a meaningful inline SVG; `aria-hidden` for
  decoration.
