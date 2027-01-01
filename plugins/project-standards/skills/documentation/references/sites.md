# Documentation sites

- Astro with Starlight. Pin both exactly in `package.json`: no caret, no
  tilde, no range. Every site of one owner runs the same pair; on 2026-12-23
  that was Astro 7.5.3 and Starlight 0.43.4. Keep `docs/` as the source and
  link it into the site as `src/content/docs`, so pages read well on the
  repository too. When the site is secondary to the product, keep it in `site/`
  with its own lockfile.
- Theme through one `customCss` file, `src/styles/<name>.css`, that maps design
  tokens to Starlight's variables: dark values on `:root`, light overrides on
  `:root[data-theme="light"]`. No other site source file holds a hex color:
  pages and components use the stylesheet's custom properties, and a mark drawn
  inline on the home page uses its classes, so it follows the theme.
- When the stylesheet is shared by several sites, each site holds a
  byte-identical copy and a lock file beside it, `<name>.css.lock`: JSON with
  `source`, `path`, `commit`, and `sha256`. Never edit a copy. Change the
  canonical file, then replace each copy and its lock.
- Set the logo with the Starlight `logo` option, from
  `src/assets/logo-dark.svg` and `src/assets/logo-light.svg`, with
  `replacesTitle: true`. The favicon is `public/favicon.svg`.
- When the owner has several sites, the sidebar ends with one group that links
  the others, the same on every site, in sentence case, with links that end in
  a slash. A site leaves out its own entry.
- Add `starlight-llms-txt`. Place `astro-mermaid` before `starlight` in the
  integrations list.
- **A homepage with `template: splash` shows no sidebar.** Any link a visitor
  needs from there goes in `hero.actions`, after the page's own actions.
- `npm ci && npm run build` passes, with an internal link check: on your computer before each pull
  request that changes the site, in the `release` level, and in the deploy job.
- **Deploy on merge to `main`.** The deploy job uses the `github-pages`
  environment and the concurrency group `pages`, and does not cancel a running
  deploy. CI does not build the site on a pull request. If the build fails in
  the deploy job, nothing is deployed and the old site stays. The yes to the
  merge covers this deploy, so the question about merging says that it deploys
  the site (see `releases`). The cost: the site can run ahead of the latest
  release, so a page says so when it describes something that is not released
  yet.

## Accessibility

- AA contrast in light and dark. Check accent colors on light backgrounds.
- A visible `:focus-visible` style, and no motion under
  `prefers-reduced-motion`.
- `role="img"` with a title for a meaningful inline SVG; `aria-hidden` for
  decoration.
