import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { Section } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Terms of use | REVV",
  description: "The rules for buying, selling and using REVV.",
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use" updated="3 December 2026">
      <p>
        These terms apply when you use REVV, a New Zealand online car marketplace. By creating an account or using
        REVV you agree to them. Our <Link href="/privacy" className="text-blue-300 underline">privacy policy</Link>{" "}
        explains how we handle personal information.
      </p>

      <Section title="What REVV is (and isn’t)">
        <p>
          REVV is a platform where sellers advertise vehicles and buyers contact them. Unless a listing says otherwise,
          REVV is not the seller, doesn’t own or inspect the vehicles, and isn’t a party to any sale. Any sale is
          between the buyer and the seller.
        </p>
      </Section>

      <Section title="Private beta">
        <p>
          REVV is in an invite-only beta. Features may change, and some listings are clearly marked{" "}
          <strong>DEMO — NOT FOR SALE</strong>; those vehicles don’t exist and can’t be bought.
        </p>
      </Section>

      <Section title="Your account">
        <ul className="list-disc space-y-2 pl-5">
          <li>Give accurate details and keep your password private. You’re responsible for activity on your account.</li>
          <li>You must be 16 or older to have an account.</li>
          <li>You can delete your account at any time from your <Link href="/account" className="text-blue-300 underline">account page</Link>.</li>
        </ul>
      </Section>

      <Section title="Listing a vehicle">
        <ul className="list-disc space-y-2 pl-5">
          <li>Only list vehicles you own or are authorised to sell, with accurate details, photos and price.</li>
          <li>Disclose known faults and any money owing on the vehicle. Traders must follow the Fair Trading Act 1986 and the Motor Vehicle Sales Act 2003, including Consumer Information Notices.</li>
          <li>Don’t use photos you don’t have the right to use, and don’t include other people’s personal information.</li>
          <li>We may remove listings that break these terms or the law.</li>
        </ul>
      </Section>

      <Section title="Offers and negotiation">
        <p>
          Offers made through REVV record what each side proposed. An accepted offer is an agreement in principle
          between buyer and seller. It doesn’t mean payment has been made, ownership has transferred, or a binding
          contract exists until the buyer and seller complete the sale themselves.
        </p>
      </Section>

      <Section title="AI tools and estimates">
        <p>
          REVV’s AI advisor, fit scores and estimates (such as running costs or price guidance) are based on listing
          information and general knowledge. They are guides, not advice, inspections or valuations, and may be wrong.
          Always check a vehicle yourself, including its WOF, registration and history, and consider a pre-purchase
          inspection.
        </p>
      </Section>

      <Section title="Using REVV fairly">
        <ul className="list-disc space-y-2 pl-5">
          <li>No scams, fake listings, spam, harassment or misleading behaviour.</li>
          <li>Don’t try to break, overload or scrape REVV, or get around its security.</li>
          <li>Report anything suspicious with the “Report listing” button.</li>
        </ul>
        <p>We may suspend or close accounts that break these terms.</p>
      </Section>

      <Section title="Responsibility">
        <p>
          Nothing in these terms limits rights you have under the Consumer Guarantees Act 1993 or the Fair Trading Act
          1986 that can’t be excluded by law. Otherwise, REVV is provided as is, and we aren’t responsible for the
          condition, legality or accuracy of vehicles and listings, or for dealings between buyers and sellers.
        </p>
      </Section>

      <Section title="Changes">
        <p>We may update these terms. If we make important changes, we’ll let you know before they apply.</p>
      </Section>

      <p className="text-sm text-slate-400">These terms are governed by New Zealand law.</p>
    </LegalPage>
  );
}
