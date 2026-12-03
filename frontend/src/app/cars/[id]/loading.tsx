import RevvLoader from "@/components/RevvLoader";

/* Instant feedback after tapping a listing while its details stream in. */
export default function Loading() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-7xl items-center justify-center px-6">
      <RevvLoader label="Loading vehicle" />
    </main>
  );
}
