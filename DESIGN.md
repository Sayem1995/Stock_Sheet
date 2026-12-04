# StockSheet — Design System (`DESIGN.md`)

> Follows the `google-labs-code/design.md` specification, `atmospheric-glass` material craft, Google AI-era visual identity principles, Chrome Modern Web Guidance, `web.dev/learn/design`, and Chrome DevTools Accessibility (`a11y-debugging`) standards.

## 1. Design Philosophy & Visual Atmosphere

- **Atmospheric Glass (Daylight Precision)**: Translucent frosted glass layers floating over a calm, softly diffused pastel atmospheric field. Every layer uses deliberate alpha-translucency, crisp luminous specular rim borders, and subtle diffused depth so dense wholesale inventory catalogs feel effortless to scan on both desktop monitors and smartphones in bright retail lighting.
- **60-30-10 Color Discipline**:
  - **60% Atmospheric Canvas**: Soft cool-tinted daylight field (`#f4f7fc`) with gentle radial luminosity that provides depth behind glass without hurting text contrast.
  - **30% Layered Glass Surfaces**: Three distinct frosted glass tiers (Navigation Chrome, Content Panels/Cards, Elevated Focus Overlays/Modals).
  - **10% High-Intent Accents**: Focused exclusively on primary actions, active category markers, and live order quantities.
- **Anti-Slop Restraint**: No decorative pulsing dots, no fake telemetry tickers, no nested cards-within-cards, no thick left accent stripes, and no static pill enclosures around ordinary metadata.

## 2. Design Tokens

```yaml
tokens:
  color:
    canvas: "#f4f7fc"
    ink_primary: "#0f172a"
    ink_secondary: "#475569"
    ink_muted: "#64748b"
    accent_primary: "#4f46e5"
    accent_primary_hover: "#4338ca"
    semantic_positive: "#059669"
    semantic_warning: "#d97706"
    semantic_danger: "#e11d48"

  glass_tiers:
    tier_1_chrome:
      fill: "rgba(255, 255, 255, 0.72)"
      blur: "24px"
      saturate: "180%"
      border: "rgba(255, 255, 255, 0.82)"
    tier_2_card:
      fill_start: "rgba(255, 255, 255, 0.84)"
      fill_end: "rgba(255, 255, 255, 0.68)"
      blur: "18px"
      saturate: "170%"
      border: "rgba(255, 255, 255, 0.86)"
    tier_3_overlay:
      fill: "rgba(255, 255, 255, 0.92)"
      blur: "30px"
      saturate: "190%"
      border: "rgba(255, 255, 255, 0.94)"

  typography:
    display_family: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif'
    body_family: '"DM Sans", system-ui, -apple-system, sans-serif'
    mono_family: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace'
    tabular_numbers: true
    heading_wrap: "balance"

  motion:
    easing_standard: "cubic-bezier(0.16, 1, 0.3, 1)"
    duration_micro: "150ms"
    duration_sheet: "190ms"
    compositor_only: ["transform", "opacity", "filter"]

  accessibility:
    min_contrast_text: "4.5:1"
    min_contrast_large: "3:1"
    min_touch_target_mobile: "44px"
    focus_ring: "2px solid #4f46e5 (offset 2px, :focus-visible)"
    respect_reduced_motion: true
```

## 3. Typography & Numeric Precision

- **Display (`Plus Jakarta Sans`)**: Headings, modal titles, category headers; uses `text-wrap: balance` to prevent orphan words.
- **Body (`DM Sans`)**: Dense catalog items, flavor names, and controls optimized for crisp 12px–15px legibility.
- **Data (`JetBrains Mono` + `tabular-nums`)**: Every order counter, unit badge, SKU count, and numeric input enforces tabular numerals so columns and steppers never jitter as numbers change.

## 4. Modern Web & Mobile Ergonomics

- **Touch Targets & Safe Areas**: Interactive controls meet `>= 44px` hitboxes on mobile, and fixed bottom navigation respects `env(safe-area-inset-bottom)` for edge-to-edge mobile displays.
- **Scroll Containment**: Modals, bottom sheets, and sidebars use `overscroll-behavior-y: contain` so scrolling inside overlays never leaks into the main viewport.
- **Motion Budget**: Micro-interactions settle within `150–200ms` using `cubic-bezier(0.16, 1, 0.3, 1)` on compositor properties only, with full `@media (prefers-reduced-motion: reduce)` compliance.

## 5. Accessibility (`a11y-debugging` Checklist)

- Provide a keyboard-accessible "Skip to main content" link targeting `#main-content`.
- Preserve high-contrast `:focus-visible` focus rings across all interactive buttons, links, tabs, and inputs.
- Pair every semantic color indicator with explicit text or icons (never convey meaning by hue alone).
- Maintain clean landmarks (`<header>`, `<aside>`, `<main>`, `<nav>`) and `aria-label` / `aria-expanded` / `aria-modal` attributes on every dialog and disclosure control.

## 6. Brand Mark & Wordmark (`BrandLogo` & `/favicon.svg`)

- **Emblem**: Luminous Atmospheric Glass squircle (`#4f46e5` → `#3b82f6` → `#0ea5e9` with top specular sheen) housing two layered translucent inventory sheets, precision ledger bars, and an emerald (`#059669`) order-ready check seal.
- **Wordmark**: `Plus Jakarta Sans` Bold (`tracking-[-0.025em]`) with `Stock` in `#0f172a` (`ink_primary`) and `Sheet` in `#4f46e5` (`accent_primary`), rendered cleanly without subtitle badges or pill frames.

