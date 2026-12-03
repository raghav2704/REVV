import Link from "next/link";

const COLUMNS = [
  {
    title: "Marketplace",
    links: [
      { href: "/#explore", label: "Explore vehicles" },
      { href: "/ai-car-finder", label: "Smart Car Finder" },
      { href: "/sell", label: "Sell your car" },
    ],
  },
  {
    title: "Your REVV",
    links: [
      { href: "/watchlist", label: "Watchlist" },
      { href: "/saved-searches", label: "Saved searches" },
      { href: "/messages", label: "Messages" },
      { href: "/my-listings", label: "My listings" },
      { href: "/account", label: "Account" },
    ],
  },
  {
    title: "REVV",
    links: [
      { href: "/privacy", label: "Privacy policy" },
      { href: "/terms", label: "Terms of use" },
    ],
  },
];

export default function Footer() {
  return (
    <footer className="relative mt-0 overflow-hidden border-t border-white/[0.07] bg-[#04080f] text-white">
      <div className="revv-grid-bg pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
      <div className="relative mx-auto grid max-w-7xl gap-10 px-6 py-14 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <span className="text-3xl font-black tracking-[-0.08em]">
            REV<span className="bg-gradient-to-br from-blue-400 to-cyan-300 bg-clip-text text-transparent">V</span>
          </span>
          <p className="mt-4 max-w-sm text-sm leading-7 text-zinc-400">
            Drive smarter. Buy better. A New Zealand marketplace for buying,
            selling and comparing vehicles with clear, honest information.
          </p>
          <p className="mt-6 text-[11px] leading-6 text-zinc-500">
            Listing details are supplied by sellers. Demonstration listings are
            clearly marked and are not for sale.
          </p>
        </div>
        {COLUMNS.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <p className="revv-eyebrow">{column.title}</p>
            <ul className="mt-4 space-y-3 text-sm">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="text-zinc-300 transition hover:text-white">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="relative border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-2 px-6 py-5 text-[11px] text-zinc-500 sm:flex-row sm:px-8">
          <span>© {new Date().getFullYear()} REVV · Made in Aotearoa New Zealand</span>
          <span>Prices in NZD</span>
        </div>
      </div>
    </footer>
  );
}
