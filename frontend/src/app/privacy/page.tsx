import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { Section } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy policy | REVV",
  description: "How REVV collects, uses, stores and protects your personal information.",
};

const CONTACT = process.env.REVV_PRIVACY_CONTACT || "privacy@revv.co.nz";

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="3 December 2026">
      <p>
        REVV is a New Zealand car marketplace. This policy explains what personal information we collect, why, who we
        share it with and your rights under the Privacy Act 2020.
      </p>

      <Section title="What we collect">
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Account details:</strong> your name, email address and a securely hashed password (we never store or see your actual password).</li>
          <li><strong>Listings you create:</strong> vehicle details, photos, price and location. Registration plate and VIN are kept private and never shown on your listing.</li>
          <li><strong>Messages and offers</strong> you send or receive about a vehicle, and their history.</li>
          <li><strong>Saved items:</strong> your watchlist and saved searches.</li>
          <li><strong>AI advisor chats:</strong> what you type to the car advisor, kept for 24 hours so the conversation can continue, then deleted.</li>
          <li><strong>Listing views:</strong> counted to show sellers how their listings perform. If you’re signed in we note which account viewed a listing on which day, only so repeat views aren’t double-counted; if you’re not, we use a daily-changing anonymous code instead of your IP address. Sellers see totals only, never who viewed.</li>
          <li><strong>Security data:</strong> your IP address is used briefly to stop abuse (for example repeated failed sign-ins). It is stored only as a one-way keyed hash that expires within hours.</li>
        </ul>
        <p>We don’t use advertising trackers, and we don’t sell personal information.</p>
      </Section>

      <Section title="Why we use it">
        <p>
          To run the marketplace: show listings, connect buyers and sellers, record offers, send account emails such as
          password resets, keep the service secure, and improve REVV. We only use information for the purpose it was
          collected for, or a directly related purpose.
        </p>
      </Section>

      <Section title="What other people can see">
        <p>
          Your listings (without plate or VIN) are visible to REVV visitors. When you message or make an offer, the
          other person sees your name, your messages and the offer history. Your email address is never shown to other
          users.
        </p>
      </Section>

      <Section title="Who we share it with">
        <p>We use a small number of service providers who process information on our behalf:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Render</strong> hosts REVV’s website and database in Singapore.</li>
          <li><strong>Anthropic</strong> (Claude) processes AI advisor messages when the AI advisor is switched on. Listing information and your chat text are sent; your name and email are not.</li>
          <li><strong>Our email provider</strong> delivers account emails such as password resets.</li>
        </ul>
        <p>
          Because these providers store or process information outside New Zealand, we only use providers that are
          required to protect it in a way comparable to the Privacy Act. We may disclose information if required by law.
        </p>
      </Section>

      <Section title="How long we keep it">
        <p>
          We keep account information while your account is active. AI chats are deleted after 24 hours. When you
          delete your account, we remove your name, email and password, delete your watchlist, saved searches and chats,
          withdraw your listings and delete their photos. Messages and offers you exchanged stay with the other person
          but show you as “Deleted user”.
        </p>
      </Section>

      <Section title="Your rights">
        <p>
          You can ask to see the personal information we hold about you and ask us to correct it. You can delete your
          account at any time from your <Link href="/account" className="text-blue-300 underline">account page</Link>.
          Contact us at <a href={`mailto:${CONTACT}`} className="text-blue-300 underline">{CONTACT}</a>. If you’re not
          happy with our response, you can complain to the{" "}
          <a href="https://privacy.org.nz" className="text-blue-300 underline" rel="noreferrer" target="_blank">Office of the Privacy Commissioner</a>.
        </p>
      </Section>

      <Section title="Security">
        <p>
          Passwords are hashed with Argon2, sessions use secure cookies, connections are encrypted, and access to
          personal information is limited to the people who need it. If a privacy breach is likely to cause serious
          harm, we’ll notify you and the Privacy Commissioner as the law requires.
        </p>
      </Section>
    </LegalPage>
  );
}
