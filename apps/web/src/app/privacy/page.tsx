import Link from 'next/link';

export default function PrivacyPage() {
  return <main className="mx-auto max-w-3xl px-5 py-10">
    <Link href="/register" className="text-accent2 underline">Back to registration</Link>
    <article className="card mt-6 space-y-5">
      <h1 className="text-3xl font-semibold">Privacy Policy</h1>
      <p>Our Space is for people aged 13 and older, subject to any higher minimum age required by local law. We process account details, authentication records, device public keys, encrypted content, public community posts, and limited routing metadata to provide the service.</p>
      <h2 className="text-xl font-semibold">Encryption</h2>
      <p>Private messages, canvas operations, and supported media are encrypted on approved devices. The server stores ciphertext and necessary metadata; it does not receive room private keys.</p>
      <h2 className="text-xl font-semibold">Community content</h2>
      <p>Posts, reels, wishes, announcements, likes, and comments are public to signed-in users and are not end-to-end encrypted. Anonymous join-interest messages hide the sender’s identity from the couple, but the service retains it for abuse prevention and account safety. The sender’s account is not automatically added to a room.</p>
      <h2 className="text-xl font-semibold">Your controls</h2>
      <p>You can manage devices, sessions, notifications, content, and account deletion from Settings. Removing a device rotates room keys. We retain security and audit records where needed to protect the service or comply with law.</p>
      <p className="text-sm text-muted">Last updated: December 1, 2026.</p>
    </article>
  </main>;
}
