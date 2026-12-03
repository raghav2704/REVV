import type { Metadata } from "next";
import AuthCard from "@/components/AuthCard";
import ResetPasswordForm from "@/components/ResetPasswordForm";

export const metadata: Metadata = {
  title: "Choose a new password | REVV",
  robots: { index: false, follow: false },
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const token = typeof params.token === "string" && /^[A-Za-z0-9_-]{20,200}$/.test(params.token) ? params.token : "";
  return (
    <AuthCard eyebrow="Account help" title="Choose a new password" intro="Pick a password you don’t use anywhere else.">
      <ResetPasswordForm token={token} />
    </AuthCard>
  );
}
