---
paths:
  - "**/*.tsx"
  - "**/*.jsx"
---

# React

- React Server Components where possible (App Router). The version is in `package.json`.
- State: Zustand for global, `useState` for local, no Redux.
- Styling: Tailwind utilities. No inline styles, no CSS modules.
- shadcn/ui for base components such as Button, Dialog and Input.
- Dark mode uses `dark:` variants. Test light and dark if the product has both.
- Fonts load through `next/font` in Next.js. Which fonts and colours: see `design.md` in this folder.
