import { LegalPageLayout } from '@/components/legal/LegalPageLayout';
import { CookiePreferencesButton } from '@/components/CookiePreferencesButton';

export const metadata = {
  title: 'Privacy Policy | Mintenance',
  description:
    'Privacy Policy for Mintenance - How we collect, use, and protect your personal information',
};

// Date of the last committed document revision, not the build date.
const POLICY_REVISION_DATE = '1 January 2027';

const h2Style: React.CSSProperties = {
  fontFamily: 'var(--me-font-display)',
  fontWeight: 500,
  fontSize: 28,
  letterSpacing: '-0.02em',
  color: 'var(--me-ink)',
  margin: '0 0 16px',
};

const h3Style: React.CSSProperties = {
  fontFamily: 'var(--me-font-display)',
  fontWeight: 500,
  fontSize: 20,
  letterSpacing: '-0.01em',
  color: 'var(--me-ink)',
  margin: '0 0 12px',
};

const pStyle: React.CSSProperties = {
  fontFamily: 'var(--me-font-body)',
  color: 'var(--me-ink-2)',
  lineHeight: 1.65,
  marginBottom: 16,
};

const listStyle: React.CSSProperties = {
  fontFamily: 'var(--me-font-body)',
  color: 'var(--me-ink-2)',
  lineHeight: 1.65,
};

export default function PrivacyPolicyPage() {
  return (
    <LegalPageLayout title='Privacy Policy' lastUpdated={POLICY_REVISION_DATE}>
      <div data-theme='mint-editorial'>
        <section className='mb-8'>
          <h2 style={h2Style}>1. Introduction</h2>
          <p style={pStyle}>
            Welcome to Mintenance Ltd (&quot;we&quot;, &quot;our&quot;,
            &quot;us&quot;). We are committed to protecting your personal
            information and your right to privacy. This Privacy Policy explains
            how we collect, use, disclose, and safeguard your information when
            you use our platform, whether through our website or mobile
            application.
          </p>
          <p style={{ ...pStyle, marginBottom: 0 }}>
            Mintenance Ltd decides how to use your account and marketplace
            information. This notice explains your choices. You can use our
            marketplace without opting into marketing or the optional photo
            check.
          </p>
        </section>

        <section
          className='mb-8 p-6'
          style={{
            background: 'var(--me-bg-2)',
            borderRadius: 'var(--me-radius-card)',
          }}
        >
          <p
            style={{
              fontFamily: 'var(--me-font-body)',
              fontWeight: 600,
              color: 'var(--me-ink)',
              marginBottom: 12,
            }}
          >
            Company Details
          </p>
          <p style={{ ...pStyle, marginBottom: 0 }}>
            <strong>MINTENANCE LTD</strong>
            <br />
            Registered Office: Suite 2 J2 Business Park, Bridge Hall Lane, Bury,
            England, BL9 7NY
            <br />
            Company Number: 16542104
            <br />
            Registered in England and Wales
            <br />
            Information Commissioner’s Office (ICO)
            <br />
            <a
              href='https://ico.org.uk/ESDWebPages/Entry/ZC115779'
              className='underline'
            >
              View Mintenance Ltd’s ICO registration ZC115779
            </a>
          </p>
        </section>

        <section className='mb-8'>
          <h2 style={h2Style}>2. Information We Collect</h2>
          <h3 style={h3Style}>2.1 Personal Information</h3>
          <p style={pStyle}>
            We collect personal information that you provide to us, including:
          </p>
          <ul className='list-disc pl-6 mb-4 space-y-2' style={listStyle}>
            <li>Name and contact details (email address, phone number)</li>
            <li>Account credentials (username, password)</li>
            <li>Profile information (photo, bio, skills, experience)</li>
            <li>Location data (postcode, address)</li>
            <li>
              Payment information processed by Stripe. If you choose a
              subscription trial, Stripe collects your payment method for
              automatic renewal. We use the checkout reference, plan, billing
              dates and payment status to manage your subscription.
            </li>
            <li>Identity verification documents (for contractors)</li>
            <li>Job details and project information</li>
            <li>Messages and communications</li>
          </ul>
          <h3 style={h3Style}>2.2 Automatically Collected Information</h3>
          <ul
            className='list-disc pl-6 mb-4 space-y-2'
            style={{ ...listStyle, marginBottom: 0 }}
          >
            <li>
              Device information (IP address, browser type, operating system)
            </li>
            <li>Usage data (pages viewed, time spent, features used)</li>
            <li>
              When you allow location access, we may use your device location
              for nearby search or to share travel progress for a job. You can
              turn off device access in Settings.
            </li>
            <li>Cookies and similar tracking technologies</li>
            <li>Analytics and performance data</li>
          </ul>
        </section>

        <section className='mb-8'>
          <h2 style={h2Style}>3. How We Use Your Information</h2>
          <p style={pStyle}>
            We use your information for the following purposes:
          </p>
          <ul
            className='list-disc pl-6 mb-4 space-y-2'
            style={{ ...listStyle, marginBottom: 0 }}
          >
            <li>
              <strong>To provide our services:</strong> Connect homeowners with
              tradespeople, facilitate job postings, manage bids and contracts
            </li>
            <li>
              <strong>To process payments:</strong> Handle transactions securely
              through our payment partners
            </li>
            <li>
              <strong>To communicate with you:</strong> Send notifications,
              updates, and respond to enquiries
            </li>
            <li>
              <strong>To improve our platform:</strong> Analyse usage patterns,
              conduct research, and develop new features
            </li>
            <li>
              <strong>To ensure safety:</strong> Verify identities, prevent
              fraud, and maintain platform integrity
            </li>
            <li>
              <strong>To comply with legal obligations:</strong> Meet regulatory
              requirements and enforce our terms
            </li>
            <li>
              <strong>Marketing:</strong> Send promotional content (with your
              consent, which you can withdraw at any time)
            </li>
          </ul>
        </section>

        <section className='mb-8'>
          <h3 id='photo-analysis' style={h3Style}>
            Optional photo analysis
          </h3>
          <p style={pStyle}>
            When you choose Send for analysis, Mintenance and its AI providers,
            including OpenAI, process the photos you select and any accompanying
            repair description to check visible details and suggest next steps.
            Processing may take place outside the UK. Use photos you have
            permission to share, without people, addresses or documents. Local
            wall comparisons run on your device. Sending a selected frame for
            analysis is a separate choice.
          </p>
          <p style={pStyle}>
            The public demo does not add a report to your account. Signed-in
            uploads may remain in private storage even if a check fails. We use
            saved photos, reports and corrections for your assessment and any
            requested review. We do not use them to train our assessment models
            during beta. Providers may retain service and security logs. Contact
            admin@mintenance.co.uk for access, correction, withdrawal or
            deletion, including after leaving the service. For a guest check,
            tell us when you used it without resending the image.
          </p>
          <h2 style={h2Style}>4. Legal Basis for Processing (UK GDPR)</h2>
          <p style={pStyle}>Under UK GDPR, we process your data based on:</p>
          <ul
            className='list-disc pl-6 mb-4 space-y-2'
            style={{ ...listStyle, marginBottom: 0 }}
          >
            <li>
              <strong>Contract performance:</strong> To provide our services to
              you
            </li>
            <li>
              <strong>Consent:</strong> For marketing communications and
              optional features
            </li>
            <li>
              <strong>Legitimate interests:</strong> To improve our services and
              prevent fraud
            </li>
            <li>
              <strong>Legal obligations:</strong> To comply with UK laws and
              regulations
            </li>
          </ul>
        </section>

        <section className='mb-8'>
          <h2 style={h2Style}>5. How We Share Your Information</h2>
          <p style={pStyle}>We may share your information with:</p>
          <ul className='list-disc pl-6 mb-4 space-y-2' style={listStyle}>
            <li>
              Contractor listings, profile details, ratings and portfolio items
              may be visible to other users or the public. A map preference
              affects map discovery only. Jobs, messages and supporting evidence
              may be available to other participants and authorised managers.
            </li>
            <li>
              Providers help us process payments (Stripe), host data and files
              (Supabase), run the website (Vercel), analyse selected photos
              (including OpenAI), deliver emails, monitor errors and provide
              optional analytics.
            </li>
            <li>
              <strong>Legal authorities:</strong> When required by law or to
              protect rights and safety
            </li>
            <li>
              <strong>Business transfers:</strong> In the event of a merger,
              acquisition, or asset sale
            </li>
          </ul>
          <p style={{ ...pStyle, marginBottom: 0 }}>
            We do not sell your personal information to third parties.
          </p>
        </section>

        <section className='mb-8'>
          <h2 style={h2Style}>6. Data Security</h2>
          <p style={pStyle}>
            We implement appropriate technical and organisational measures to
            protect your personal information, including:
          </p>
          <ul className='list-disc pl-6 mb-4 space-y-2' style={listStyle}>
            <li>Encryption of data in transit (SSL/TLS) and at rest</li>
            <li>Secure authentication and access controls</li>
            <li>
              Restricted access to private uploads and time-limited file links
            </li>
          </ul>
          <p style={{ ...pStyle, marginBottom: 0 }}>
            However, no method of transmission over the Internet is 100% secure.
            We cannot guarantee absolute security but are committed to
            protecting your data.
          </p>
        </section>

        <section className='mb-8'>
          <h2 style={h2Style}>7. Your Rights Under UK GDPR</h2>
          <p style={pStyle}>You have the right to:</p>
          <ul className='list-disc pl-6 mb-4 space-y-2' style={listStyle}>
            <li>
              <strong>Access:</strong> Request a copy of your personal data
            </li>
            <li>
              <strong>Rectification:</strong> Correct inaccurate or incomplete
              data
            </li>
            <li>
              <strong>Erasure:</strong> Request deletion of your data
              (&quot;right to be forgotten&quot;)
            </li>
            <li>
              <strong>Restriction:</strong> Limit how we process your data
            </li>
            <li>
              <strong>Portability:</strong> Receive your data in a structured,
              machine-readable format
            </li>
            <li>
              <strong>Object:</strong> Object to processing based on legitimate
              interests
            </li>
            <li>
              <strong>Withdraw consent:</strong> For processing based on consent
            </li>
            <li>
              <strong>Complain:</strong> Lodge a complaint with the Information
              Commissioner&apos;s Office (ICO)
            </li>
          </ul>
          <p style={{ ...pStyle, marginBottom: 0 }}>
            To exercise these rights, contact us at admin@mintenance.co.uk. We
            may ask you to confirm your identity. The download in Settings
            contains selected account and marketplace records, payment details,
            assessment dates and review status, privacy requests and
            preferences. For files, complete assessments, tenant records or
            information outside the download, ask us for assisted access. We may
            need to protect information about others.
          </p>
        </section>

        <section className='mb-8'>
          <h2 style={h2Style}>8. Data Retention</h2>
          <p style={pStyle}>
            We retain your personal information for as long as necessary to
            provide our services and comply with legal obligations:
          </p>
          <ul
            className='list-disc pl-6 mb-4 space-y-2'
            style={{ ...listStyle, marginBottom: 0 }}
          >
            <li>
              We keep account and service information while you use the service.
              Account closure can require a review before erasure, particularly
              for shared jobs, organisations, disputes and transactions.
            </li>
            <li>
              We use uploaded photos and reports while needed for the requested
              service or a review. A temporary file link expiring does not erase
              the stored file. Contact us to request removal, including for
              interrupted uploads.
            </li>
            <li>
              We may retain contracts, financial records, messages and dispute
              evidence for applicable accounting obligations, claims, disputes
              and the rights of other participants. The period depends on the
              record and when those obligations end.
            </li>
            <li>
              We keep opt-out records to respect your preferences. We may retain
              security and request records to investigate incidents and document
              how we handled your requests.
            </li>
            <li>
              Copies can remain in backups and provider systems until their
              retention cycles end. Contact us about a specific record or any
              remaining hold.
            </li>
          </ul>
        </section>

        <section className='mb-8'>
          <h2 style={h2Style}>9. Cookies and Tracking Technologies</h2>
          <p style={pStyle}>
            You can change optional analytics choices, including session replay,
            at any time. Withdrawing consent stops replay. Essential security
            and error reporting remain enabled.
          </p>
          <CookiePreferencesButton />
          <p style={pStyle}>We use cookies and similar technologies to:</p>
          <ul className='list-disc pl-6 mb-4 space-y-2' style={listStyle}>
            <li>Keep you signed in</li>
            <li>
              Remember your preferences. During agency email verification, a
              cookie remembers the Properties page for up to 30 minutes in the
              same browser. It contains no contact or sign-in details.
            </li>
            <li>Analyse site usage and improve performance</li>
            <li>Provide personalised content</li>
          </ul>
          <p style={{ ...pStyle, marginBottom: 0 }}>
            You can control cookies through your browser settings. Note that
            disabling cookies may affect platform functionality.
          </p>
        </section>

        <section className='mb-8'>
          <h2 style={h2Style}>10. Children&apos;s Privacy</h2>
          <p style={{ ...pStyle, marginBottom: 0 }}>
            Our services are not intended for individuals under 18 years of age.
            We do not knowingly collect personal information from children. If
            you become aware that a child has provided us with personal
            information, please contact us immediately.
          </p>
        </section>

        <section className='mb-8'>
          <h2 style={h2Style}>11. International Data Transfers</h2>
          <p style={pStyle}>
            Our providers may process data outside the UK. The destination and
            transfer arrangements depend on the service. To request information
            about a provider, country or applicable safeguards, including how to
            obtain a copy, email admin@mintenance.co.uk.
          </p>
        </section>

        <section className='mb-8'>
          <h2 style={h2Style}>12. Changes to This Privacy Policy</h2>
          <p style={{ ...pStyle, marginBottom: 0 }}>
            We may update this Privacy Policy from time to time. We will notify
            you of significant changes by email or through a prominent notice on
            our platform. We will seek permission where required for new uses.
          </p>
        </section>

        <section
          className='mb-8 p-6'
          style={{
            background: 'var(--me-brand-soft)',
            borderRadius: 'var(--me-radius-card)',
            borderLeft: '4px solid var(--me-brand)',
          }}
        >
          <h2 style={h2Style}>13. Contact Us</h2>
          <p style={pStyle}>
            If you have questions about this Privacy Policy or wish to exercise
            your rights, please contact us:
          </p>
          <div
            className='space-y-2'
            style={{
              fontFamily: 'var(--me-font-body)',
              color: 'var(--me-ink-2)',
            }}
          >
            <p>
              <strong>Email:</strong> admin@mintenance.co.uk
            </p>
            <p>
              <strong>Post:</strong> Privacy team, Mintenance Ltd, Suite 2 J2
              Business Park, Bridge Hall Lane, Bury, England, BL9 7NY
            </p>
          </div>
        </section>

        <section className='mb-8'>
          <h3 style={h3Style}>Complaints to the ICO</h3>
          <p style={pStyle}>
            If you are not satisfied with our response, you have the right to
            lodge a complaint with the Information Commissioner&apos;s Office:
          </p>
          <div
            className='space-y-2'
            style={{
              fontFamily: 'var(--me-font-body)',
              color: 'var(--me-ink-2)',
            }}
          >
            <p>
              <strong>Website:</strong>{' '}
              <a
                href='https://ico.org.uk'
                className='hover:underline focus:outline-none focus:ring-2 focus:ring-offset-2 rounded'
                style={{ color: 'var(--me-brand)' }}
                target='_blank'
                rel='noopener noreferrer'
              >
                ico.org.uk
              </a>
            </p>
            <p>
              <strong>Phone:</strong> 0303 123 1113
            </p>
            <p>
              <strong>Post:</strong> Information Commissioner&apos;s Office,
              Wycliffe House, Water Lane, Wilmslow, Cheshire, SK9 5AF
            </p>
          </div>
        </section>
      </div>
    </LegalPageLayout>
  );
}
