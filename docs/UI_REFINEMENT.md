# 3D car mark and site refinement (3 December 2026)

Branch `3d-refinement` (from `car-finder-2.1-hero-composition`). Screenshots are in
[`refinement-2026-12/`](refinement-2026-12/). The homepage hero film is unchanged, and so is the
header height it is sized against (73 px desktop, 69 px phone, measured before and after).

## 1. The 3D car mark

An original low-poly wedge coupé, designed for REVV rather than modelled on any real car or badge.
It sits next to the REVV wordmark in the header and footer, and appears on the sign-in pages, empty
states, loading states, the new 404/error pages and the favicon (`app/icon.svg`).

![The mark from four angles](refinement-2026-12/car-mark-angles.png)

**How it works.** `src/lib/car-mesh.ts` is a ~210-line flat-shaded renderer: 59 faces (at most 33 visible at once) are
rotated, back-face culled, layered and painter-sorted, then drawn as SVG polygons. No WebGL and
no three.js. It runs the same on the server, so every mark is sent as a static SVG frame in the
HTML and paints before any JavaScript loads.

**Motion** (`RevvCarMark`, prop `motion`):

| Where | Motion |
| --- | --- |
| Header logo, sign-in and register cards | `intro`: one turn when it first appears, then rests; turns again on hover or keyboard focus of its link |
| Footer logo, empty states, 404/error | `hover`: rests, turns on hover/focus |
| Loading states (`RevvLoader`) | `spin`: continuous, but only while something is loading |

It only animates while on screen (IntersectionObserver), stops in background tabs, and never moves
under `prefers-reduced-motion` (verified: the rendered frame is identical 600 ms apart). Nothing
loops forever in the header, so it doesn't distract from the page or count as auto-playing motion.

**Cost, measured on a production build:** 5.1 kB minified, **2.5 kB gzipped**, in the shared layout
chunk. 0.05 ms to compute a frame. For comparison, three.js alone is around 150 kB gzipped.
I did not split it into a lazy chunk: it would cost an extra request to save 2.5 kB, and the static
frame is already in the HTML, so there is nothing to wait for.

## 2. Refinement pass: what changed and why

Each item fixes something seen in the before screenshots, not a restyle.

**Phones (375 px)**
- **Home:** the filter panel (about 1.5 screens tall on a phone) came before any car. Filters now fold behind a
  "Make, price, year & more" button on phones, with a count of active filters. The keyword
  search stays visible. Desktop is unchanged.
- **Car detail:** price, Save, Make an Offer and Contact Seller were below the specs, the description
  and similar cars. They now come straight after the photos. The duplicate price chip in the heading
  is hidden below desktop width, and the "Demonstration listing — not for sale" note now also sits
  under the price in the action card, so demo listings stay clearly marked at every width.
  Thumbnails are now a swipeable row instead of a ragged second line.
- **Messages and Offers:** an empty "pick a conversation" panel took a full screen below the inbox.
  It is hidden on phones until you open a conversation or offer, which then scrolls into view.
- **Signed-in menu:** links are 44 px touch targets and the current page is underlined.

**Desktop**
- **Header:** signed in, the menu wrapped onto two rows at 1440 px (it did before this work too).
  It is now one row at 1280 px and wider; below that, signed-in visitors get the menu button.
  The header also no longer shows the first name next to the avatar on desktop (it is in the title
  tooltip and the phone menu).
- **Car detail:** the sticky price card stuck at `top-6`, sliding under the sticky header. Now `top-24`.

**States**
- New dark **404** and **error** pages (`not-found.tsx`, `error.tsx` with `retry()`). Before, these
  fell back to Next.js's plain white pages.
- **Loading:** car-detail route shows a loader instantly (`cars/[id]/loading.tsx`); inbox, Deal Room,
  watchlist and Seller Studio use the same `RevvLoader` instead of plain "Loading…" text.
  The header's "Checking account..." text is now a skeleton with screen-reader text.
- **Empty states:** one `EmptyState` component replaces emoji (💬 🤝 🚘 ♡), which look different on
  every device. Each now says what to do next and offers a button.
- **Seller Studio** said "No matching vehicles — try another search" to sellers with no listings at
  all. It now says "No vehicles listed yet" with a "+ List a vehicle" button.
- Emoji icons in Seller Studio and My Listings stat cards became a small matching line-icon set
  (`RevvIcon`). My Listings cards without photos use the body-type placeholder.

**Accessibility**
- **Contrast:** small grey text used `slate-500`/`zinc-500` (about 3.9:1 on the dark surfaces, below
  the 4.5:1 minimum). Raised to `slate-400`/`zinc-400` (about 7:1) site-wide, including placeholders;
  10 px disclaimers went to 11 px.
- Message and offer counts in the header now read "3 unread" / "2 pending" to screen readers.
- Photo thumbnails: the button says "View photo 2 of 5"; the image inside is decorative.
- Active page is marked with `aria-current="page"` in the header.
- New `.revv-press` class: a subtle press-down on tap (off under reduced motion).

## Verification

- `tsc --noEmit` and `eslint` clean; `next build` succeeds.
- Headless Chrome at 375 px (2× DPR, mobile) and 1440 px on all pages: home, car detail, sell,
  seller studio, messages, offers, watchlist, login, register, AI car finder, saved searches,
  my listings, 404. No horizontal overflow on any page. The header was also checked at 1280, 1024 and 800 px.
- Built-in browser: hover/focus animation on the header mark, the phone layout of a demo listing.
- Signed-in pages were checked with a local test account on the dev database
  (`ui-refinement-test@example.com`, user id 5). It has no listings, messages or offers, so the
  populated states of those pages were not re-screenshotted.

## Not done / follow-ups

- Admins get one more header link (Admin Dashboard); at exactly 1280 px that may wrap. Grouping the
  account links into an avatar menu would fix it for good.
- The Sell form is long on phones (about 6 screens); splitting it into steps is a bigger change.
- Home and the AI car finder still use a mix of `#111E32`-style hex surfaces and the `revv-card`
  token; consolidating them is cosmetic and was left alone.
