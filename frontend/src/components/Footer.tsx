import Link from "next/link";
import RevvLogo from "@/components/RevvLogo";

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
      { href: "/dealer", label: "For dealers" },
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
          <Link href="/" aria-label="REVV home" className="inline-flex rounded-lg">
            <RevvLogo motion="hover" />
          </Link>
          <p className="mt-4 max-w-sm text-sm leading-7 text-zinc-400">
            Drive smarter. Buy better. A New Zealand marketplace for buying,
            selling and comparing vehicles with clear, honest information.
          </p>
          <p className="mt-6 text-xs leading-6 text-zinc-400">
            Listing details are supplied by sellers. Demonstration listings are
            clearly marked and are not for sale.
          </p>
        </div>
        {COLUMNS.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <p className="revv-eyebrow">{column.title}</p>
            <ul className="mt-3 space-y-1 text-sm">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="inline-flex min-h-8 items-center text-zinc-300 transition hover:text-white">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="relative border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-2 px-6 py-5 text-xs text-zinc-400 sm:flex-row sm:px-8">
          <span>© {new Date().getFullYear()} REVV · Made in Aotearoa New Zealand</span>
          <span>Prices in NZD</span>
        </div>
      </div>
    </footer>
  );
}
