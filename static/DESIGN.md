# Shipped design rules: "creative, but professional"

Keep the concept exactly as it is: kraft paper, ink, signal orange, stamps, the label, the departures board, the printed recap, Big Shoulders Display and IBM Plex Mono. What changes is the **discipline**. It should feel like a well-made product from a serious company that happens to have a postal identity, not a themed toy.

## 1. Readability first
- Minimum text size is **11px**, and only for caps micro-labels. Labels: 11px, weight 600, tracking 0.08em.
- Body and help text: **13–14px**, line-height 1.45, **sentence case**, in `--font-body`. Mono is for data only: keys, dates, counts, codes and the message preview.
- Caps are for labels, stamps and display headings only. Never for sentences or help text.
- All text meets WCAG AA contrast on kraft. `--ink-soft` must reach at least 4.5:1, so darken it if needed.

## 2. Motion with purpose
- No perpetual motion. The ticker is static, or advances one item every 6s with a fade and pauses on hover. No blinking slots, no rolling road, no infinite animations.
- Animate only on a state change: a stamp lands, a slip is routed, a slide changes. Use 150–350ms ease-out. Everything is instant under `prefers-reduced-motion`.
- Content never depends on an animation to become visible.

## 3. Calmer ornament
- Stamps rotate at most ±3°, and colour means something: customs green for success, stamp red for a problem, ink for neutral.
- Each view has one signal-orange element: the primary action. Other orange accents become ink.
- Hazard tape appears only on the demo ribbon. Barcodes, QR blocks and crop marks stay, but at reduced weight so the data leads.
- Keep the voice in headings and stamps, but always pair the metaphor with plain words nearby. For example, put "Not delivered: request is closed for comments" under "RETURN TO SENDER".

## 4. Grid and rhythm
- Spacing uses a 4px base on the scale 4/8/12/16/24/32. Zone padding is 12px on the panel and 16–24px on pages.
- Labels share a baseline. Numbers are right-aligned and use `font-variant-numeric: tabular-nums`.
- Rules: 1px ink inside zones, 2px on zone and section edges. Dashed lines are only for tear lines and list separators.
- Tables use fixed column tracks, and nothing breaks mid-word except long names.

## 5. Product completeness
- Every view has designed loading, empty, error and partial states:
  - Loading: ruled skeleton rows, no spinners.
  - Empty: what's missing, plus the next action.
  - Error: plain words, plus Retry.
- Focus ring: 2px `--route` outline at a 2px offset on every interactive element. Hit targets are at least 32px tall, 44px on touch.
- Buttons say what happens, like "Link to LOOP-142" or "Copy sales note".
- No page-level horizontal scroll at 320px (panel) or 1024px (pages).

## 6. Consistency
- All three apps share identical values in `tokens.css` and `shared.css`: type sizes, colours, label style, buttons, focus, stamps.
- There is one button system, with the same heights everywhere:
  - Primary: signal fill with ink text.
  - Secondary: ink outline.
  - Text button: underlined.
