# apps/theme

Shared design tokens for the three private apps (`apps/landing`, `apps/docs`, `apps/playground`). Not a workspace package: each app imports the files by relative path.

- `theme.css`: the cream, red and black palette as Tailwind v4 theme variables (`@theme static`, so scripts can read them with `getComputedStyle`), the font tokens, focus rings, and the shared light-surface components (`ui-card`, `ui-btn-*`, `ui-input`, `ui-chip-*`, `ui-skeleton`). Import it right after `@import "tailwindcss";`.
- `fonts/`: Space Grotesk and JetBrains Mono (variable woff2, latin), loaded by each app's `app/layout.tsx` with `next/font/local` as `--font-space-grotesk` and `--font-jetbrains-mono`.

Do not add colours here: every state uses these tokens with an icon and a word.
