# Custom Profile Themes — Design Spec

Status: **Shipped** · Owner: UI/UX · Consumers: `frontend/` (Next.js), `backend/`

Tracks issues: **#21** — *UI/UX: Design custom profile themes system*

---

## 1. Problem & Goal

The README Roadmap calls for **custom profile themes** so creators can
personalize their public page beyond the current single default look. Today
every creator's `/{username}` page renders with the same neobrutalism palette
(`frontend/app/globals.css`) regardless of who they are. This spec describes
the shipped implementation: a free-form hex theme editor with WCAG contrast
enforcement, a font choice, and a layout choice.

## 2. Design Decisions (short version)

1. **Free-form hex theming.** A creator picks any `backgroundColor` and
   `accentColor` using hex color inputs (`ThemeEditor.tsx` uses
   `type="color"`). The backend enforces WCAG AA contrast before persisting,
   so the abuse/readability concern is handled by the guard rather than
   restricting input.
2. **Background + accent theming, plus font and layout.** The shipped
   `themeSchema` accepts four fields: `backgroundColor`, `accentColor`,
   `font` (`"default" | "serif" | "mono" | "system"`), and `layout`
   (`"default" | "compact" | "centered"`). This is wider than accent-only.
3. **Themes apply only to the public profile, not the dashboard/settings
   chrome.** A creator's own dashboard always renders in the default palette;
   only the page other people see (`/{username}`) is themed.
4. **Null resets to the default design.** A `null` theme value removes all
   overrides and restores the global styles.
5. **WCAG AA contrast is enforced at save time.** The backend validates:
   - The `backgroundColor` must have at least 4.5:1 contrast ratio against
     either ink color (`#0a0a0a` or `#f4f2ec`), so text is always readable.
   - The `accentColor` must have at least 4.5:1 contrast against `#ffffff`
     (button text color), so primary buttons remain legible.

## 3. Where Theme Editing Lives

`ThemeEditor.tsx` is the shipped component. It is surfaced in the creator
settings panel (same section-based layout as the rest of `frontend/app/settings/page.tsx`).
It exposes:

- A `type="color"` input for `backgroundColor`.
- A `type="color"` input for `accentColor`.
- A `font` selector with the four enum values.
- A `layout` selector with the three enum values.
- A live preview that updates on every change (client-state only, no
  round-trip) so the creator sees results before saving.
- A "reset to default" action that sends `null`, clearing the stored theme.

## 4. Data Model

The Prisma schema stores the theme as `theme Json?` on the creator record
(not an enum column). The backend schema is defined in
`backend/src/schemas/creators.ts`:

```ts
// All four fields are required when a theme is provided.
{
  backgroundColor: string; // hex, e.g. "#7c3aed"
  accentColor:     string; // hex, e.g. "#ffffff"
  font:    "default" | "serif" | "mono" | "system";
  layout:  "default" | "compact" | "centered";
}
```

Sending `null` for the `theme` field resets the profile to the default design.

### WCAG contrast guard

```
contrastRatio(backgroundColor, "#0a0a0a") >= 4.5  OR
contrastRatio(backgroundColor, "#f4f2ec") >= 4.5

contrastRatio(accentColor, "#ffffff") >= 4.5
```

Both checks are enforced by `updateThemeSchema` in `creators.ts`. Values that
fail return a 400 with a path-specific error message.

## 5. How a Theme Renders on the Public Profile

`CreatorProfileClient` (rendered from `frontend/app/[username]/page.tsx`) reads
the creator's `theme` JSON and applies it as inline CSS custom property
overrides on its root element, e.g.:

```tsx
style={{
  '--color-bg': theme.backgroundColor,
  '--color-primary': theme.accentColor,
  // font and layout classes applied via className
}}
```

This scoping ensures theme variables never leak into the dashboard or settings
chrome.

## 6. Responsive Behavior

| Breakpoint | Behavior |
| --- | --- |
| Settings, ≥ 640px | ThemeEditor color inputs side-by-side; preview card beside inputs. |
| Settings, < 640px | Inputs stacked; preview card below. |
| Public profile | Theming is a CSS variable override only — it does not change any existing responsive layout rule on `[username]/page.tsx` at any breakpoint. |

## 7. Empty / Edge States

| Case | Behavior |
| --- | --- |
| Creator has never set a theme (`theme` is `null`) | Renders with the global default palette — zero visual change for every existing profile until a creator opts in. |
| Theme saved but creator later has no accepted-asset / goal set | Themed elements that would be hidden anyway (e.g. goal bar) stay hidden; no theme-specific empty state needed. |
| Visitor's browser has `forced-colors: active` | Preset token overrides are bypassed by the browser's forced-color mode; the profile falls back to system colors. |

## 8. Acceptance Criteria Map

| Acceptance criterion | Where covered |
| --- | --- |
| Spec describes the shipped fields and schema | §4 |
| WCAG contrast guard is documented | §4 (contrast guard) |
| Null reset behaviour is documented | §2 (Decision 4), §4 |
| ThemeEditor location is documented | §3 |
| Designs cover responsive behavior | §6 |

## 9. Implementation Checklist (shipped)

- [x] Data: `theme Json?` column on the creator record (Prisma). Schema
      validated by `themeSchema` / `updateThemeSchema` in
      `backend/src/schemas/creators.ts`.
- [x] Backend: `updateThemeSchema` accepts the four-field object or `null`;
      WCAG AA contrast is enforced before persist; reuses the existing
      profile-save endpoint.
- [x] Frontend: `ThemeEditor.tsx` with `type="color"` inputs for
      `backgroundColor` and `accentColor`, `font` and `layout` selectors,
      live preview, and a null-reset action.
- [x] Settings: `ThemeEditor` surfaced in `frontend/app/settings/page.tsx`.
- [x] Public profile: `CreatorProfileClient` applies the stored theme as
      scoped CSS custom property overrides on its root element, never leaking
      into dashboard/settings chrome.

## 10. Alternatives Considered

### Six curated presets (not shipped)

An earlier design iteration proposed six named accent presets (Violet, Lime,
Cyan, Pink, Orange, Lilac) stored as a `profileTheme` enum defaulting to
`"violet"`. This was superseded because:

- Free-form hex with a WCAG guard gives creators more expressive range while
  keeping the safety guarantee (contrast enforcement) the preset approach was
  trying to provide.
- A `Json?` column is more extensible than an enum for future theme fields
  (font, layout) without a schema migration per addition.

The preset token values from the earlier design are preserved below for
reference only and are **not** part of the shipped system.

| Preset | Light `--color-primary` | Dark `--color-primary` |
| --- | --- | --- |
| Violet (was default) | `#7c3aed` | `#7c3aed` |
| Lime | `#65a30d` | `#b4f461` |
| Cyan | `#0891b2` | `#6fd3ff` |
| Pink | `#db2777` | `#ff9db1` |
| Orange | `#ea580c` | `#ff7a5c` |
| Lilac | `#7c6fd6` | `#c4b5fd` |
