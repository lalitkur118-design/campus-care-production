import { CONTACT, hasContact } from '@/lib/siteContact';

function Page({ title, intro, children }) {
  return (
    <div className="animate-fade-in">
      <div className="cc-hero border-b border-ink-200 px-6 py-14 text-center">
        <h1 className="text-3xl font-bold tracking-tight text-ink-900 md:text-4xl">{title}</h1>
        {intro && <p className="mx-auto mt-2 max-w-2xl text-ink-600">{intro}</p>}
      </div>
      <div className="mx-auto max-w-3xl space-y-8 px-4 py-8 text-sm leading-relaxed text-ink-700 md:text-base">{children}</div>
    </div>
  );
}
const H = ({ children }) => <h2 className="mb-3 border-b border-ink-200 pb-1.5 text-xl font-bold tracking-tight text-brand-text">{children}</h2>;

export function PrivacyPolicy() {
  return (
    <Page title="Privacy Policy" intro="What Campus Care stores about you, why, and who can see it.">
      <section><H>What we collect</H>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Account details:</strong> name, college email, roll number (students) or faculty ID (faculty), department, year, hostel (if given), mobile number (required at registration, and for staff), username, and a hashed password. Passwords are never stored in readable form.</li>
          <li><strong>Complaints:</strong> the title, description, location, category, status history, comments and any photos you attach.</li>
          <li><strong>Notifications:</strong> the messages we send you about your complaints, and whether each email or SMS was delivered.</li>
          <li><strong>Security records:</strong> sign-in and administrative actions are written to an audit log with the time and the IP address of the request.</li>
        </ul>
      </section>
      <section><H>Why we use it</H>
        <p>Only to run the complaint process: to verify that you belong to the college, route your complaint to the right staff, keep you informed, show administrators how complaints are handled, and keep the service secure. We do not sell your data and do not use it for advertising.</p>
      </section>
      <section><H>Who can see it</H>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>You</strong> see your own account and complaints.</li>
          <li><strong>Assigned staff</strong> see the complaints assigned to them, including your name and the comments on them.</li>
          <li><strong>Administrators</strong> see all complaints, accounts and reports.</li>
          <li><strong>Anonymous complaints:</strong> if you choose &ldquo;anonymous&rdquo;, your name is hidden from staff and from other users. Administrators can still see who filed it, to prevent misuse, and that view is recorded in the audit log. Do not write your name in the description or in photos of an anonymous complaint.</li>
          <li><strong>Private notes</strong> written by staff or administrators are never shown to students.</li>
        </ul>
      </section>
      <section><H>Services that handle your data for us</H>
        <ul className="list-disc space-y-1 pl-5">
          <li>Email (verification codes and complaint updates) is sent through Gmail SMTP.</li>
          <li>Text messages about complaint progress may be sent through Twilio, if the college has turned SMS on. Verification codes are never sent by SMS.</li>
          <li>Data is kept in a MongoDB database, and uploaded photos in the college&rsquo;s configured file storage.</li>
        </ul>
      </section>
      <section><H>How long we keep it</H>
        <p>Read notifications and their delivery records are deleted automatically after about 6 months. Complaints, comments and audit records are kept for as long as the college needs them for its own records. Ask an administrator if you want your account removed.</p>
      </section>
      <section><H>On your device</H>
        <p>Campus Care does not use advertising or tracking cookies. Your browser stores a sign-in token (removed when you log out), and your language and light/dark preference. The installable app caches only the page shell for offline use, never your complaints.</p>
      </section>
      <section><H>Your choices</H>
        <p>You can view and update your profile, ask an administrator to correct or delete your data, and choose anonymous when filing a complaint. See the <strong>Contact</strong> page for how to reach the college.</p>
      </section>
    </Page>
  );
}

export function Terms() {
  return (
    <Page title="Terms of Use" intro="The rules for using Campus Care.">
      <section><H>Who may use it</H>
        <p>Campus Care is for students, staff and administrators of the college. Students register with their own college email. Staff and administrator accounts are issued by the college. Keep your password private; you are responsible for activity on your account.</p>
      </section>
      <section><H>Using it properly</H>
        <ul className="list-disc space-y-1 pl-5">
          <li>Report real problems about water, food, electricity or maintenance, with accurate details.</li>
          <li>Do not file false, abusive or repeated complaints, or post offensive or unlawful content or photos.</li>
          <li>Do not try to access other people&rsquo;s accounts or data, or disrupt the service.</li>
          <li>Anonymous complaints are limited per day. The college may identify the sender of an anonymous complaint if it is abused.</li>
        </ul>
      </section>
      <section><H>What happens to complaints</H>
        <p>Administrators review each complaint and assign it to staff. Campus Care records and tracks the work; it does not guarantee a particular outcome or time. Some complaints may be rejected, merged with similar ones, or closed with a reason shown to you.</p>
      </section>
      <section><H>Action by the college</H>
        <p>The college may suspend or remove an account, or delete content, that breaks these terms or the college&rsquo;s own rules.</p>
      </section>
      <section><H>Availability</H>
        <p>We try to keep the service running but it is provided as it is, and it may be unavailable for maintenance or because of problems outside our control. Email and SMS delivery depend on third-party providers and are not guaranteed.</p>
      </section>
      <section><H>Changes</H>
        <p>These terms and the Privacy Policy may be updated. Continuing to use Campus Care after a change means you accept it.</p>
      </section>
    </Page>
  );
}

export function Contact({ onNavigate }) {
  const rows = [['Email', CONTACT.email, CONTACT.email && `mailto:${CONTACT.email}`], ['Phone', CONTACT.phone, CONTACT.phone && `tel:${CONTACT.phone.replace(/\s/g, '')}`], ['Address', CONTACT.address], ['Office hours', CONTACT.hours]].filter(r => r[1]);
  return (
    <Page title="Contact" intro="Need help with your account or a complaint?">
      <section><H>Reach the college office</H>
        {hasContact()
          ? <dl className="divide-y divide-ink-200 rounded-lg border border-ink-200 bg-surface">{rows.map(([label, value, href]) => <div key={label} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:gap-6"><dt className="w-28 shrink-0 font-semibold text-ink-900">{label}</dt><dd>{href ? <a className="text-primary-600 hover:underline" href={href}>{value}</a> : value}</dd></div>)}</dl>
          : <p className="rounded-lg border border-ink-200 bg-surface p-4">The college has not added contact details yet. Please ask at the administration office.</p>}
      </section>
      <section><H>Before you write</H>
        <ul className="list-disc space-y-1 pl-5">
          <li>For a problem on campus, use <strong>Login → New complaint</strong>. It is tracked and you get updates.</li>
          <li>Forgot your password? Use &ldquo;Forgot password&rdquo; on the login screen.</li>
          <li>For wrong or deleted account data, contact the office above. See the <button type="button" className="text-primary-600 hover:underline" onClick={() => onNavigate('privacy')}>Privacy Policy</button>.</li>
        </ul>
      </section>
    </Page>
  );
}
