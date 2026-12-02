import { Text, View } from 'react-native';

/** Shown on the consent screen after sign-up and under Profile → Privacy statement. */
export const PRIVACY_LAST_UPDATED = 'December 1, 2026';

/**
 * When this version took effect. Users who accepted before it are asked to
 * accept again, so bump it (and PRIVACY_LAST_UPDATED) when the text changes.
 */
// Just after this version went live (pushed 00:56 UTC; Vercel builds in ~2-3 min):
// everyone who accepted the earlier text, which didn't mention Modal or
// recruiters' rankings, is asked to review it again.
export const PRIVACY_EFFECTIVE_AT = '2026-12-01T01:01:00Z';

export function hasAcceptedCurrentPrivacy(acceptedAt: string | null | undefined): boolean {
  return !!acceptedAt && new Date(acceptedAt).getTime() >= new Date(PRIVACY_EFFECTIVE_AT).getTime();
}

interface Section {
  heading: string;
  body?: string;
  bullets?: string[];
}

const SECTIONS: Section[] = [
  {
    heading: 'What we collect',
    bullets: [
      'Account details: your email address, your password (stored only as a secure hash by our sign-in provider), your name and whether you are a job seeker or a recruiter.',
      'Profile details: the job title you want, skills, salary range, a short bio and, if you add one, your resume text. When you upload a resume file, we read the text out of it and do not keep the file itself.',
      'Where you live: if you choose a home state, we use it to compare job pay with prices where you live. Only you can see it.',
      'Activity in the app: the jobs you swipe on, jobs you save and any notes or application stages you add, your matches and your chat messages.',
      'Recruiters: the job listings you post and the candidates you swipe on.',
    ],
  },
  {
    heading: 'How we use it',
    bullets: [
      'To recommend jobs. Your title, skills, bio and resume are turned into an AI "embedding" that is compared with job listings to produce match scores. Contact details (name, email, phone, address, links) are removed before this step. The embedding model runs on our own database provider; your profile is not sent to an outside AI company.',
      'To personalize your ranking. Once a day we train a small model on your own swipes (job titles, skills, salary ranges, remote or on-site, and match scores; never your name, email, bio or resume) on Modal, a cloud computing provider. It is stored under a code made from your user ID so the app can load it, and it orders your jobs (or, for recruiters, your applicants) only if it predicted your recent swipes better than the standard match score. If you apply to a job posted in JobSwipe, that recruiter’s ranking can also learn from their yes or no on your job title, skills and salary range.',
      'To improve recommendations. We study swipe data to make match scores more accurate. Data used for this has names, emails, bios and resume text removed, and your user ID replaced with a short code.',
      'To run the app: signing you in, showing your saved jobs and delivering chat messages.',
    ],
  },
  {
    heading: 'Who can see it',
    bullets: [
      'When you swipe right on a job posted in JobSwipe, that job’s recruiter can see your profile, including your resume text, salary range and skills, so they can decide whether to match with you.',
      'When you match, the other person sees your name and photo, and the messages you send them.',
      'Other users cannot browse or search your profile.',
      'Jobs imported from other job boards have no recruiter on JobSwipe, so saving one shares nothing. When you tap Apply, you leave JobSwipe and that site’s own privacy policy applies.',
    ],
  },
  {
    heading: 'Who we share it with',
    body:
      'We do not sell your data or use it for advertising. It is stored with Supabase, which hosts our database and sign-in. The web version of the app is served by Vercel. Modal runs the daily training of personalized ranking models, using only the fields listed above. These providers process data only to run the service for us.',
  },
  {
    heading: 'Usage statistics (web only)',
    body:
      'The web version uses Vercel Web Analytics to count visits. It records which pages are viewed and general information such as browser, device type and country. It does not use cookies and does not receive your profile, resume or messages. The iPhone and Android apps do not use it.',
  },
  {
    heading: 'On your device',
    body:
      'The app keeps you signed in and remembers your job filters and your personal ranking settings on this device. Signing out removes your sign-in and your ranking settings from the device.',
  },
  {
    heading: 'Your choices',
    bullets: [
      'You can view and change your profile at any time under Profile → Edit profile.',
      'You can delete your account at any time under Profile → Delete account. This permanently removes your account, profile, resume, swipes, saved jobs, matches and messages. For recruiters, it also removes your job listings. Deletion takes effect immediately and cannot be undone. Your personalized ranking model is removed at the next daily training run, within 24 hours. Data already used to improve recommendations (see above) is stored only under a short code, not your name or email, and is not linked back to you, so it is not affected.',
    ],
  },
  {
    heading: 'Changes',
    body:
      'If we change this statement in a way that matters, we will ask you to review it again in the app.',
  },
];

export function PrivacyStatement() {
  return (
    <View>
      <Text className="text-sm text-gray-500">Last updated {PRIVACY_LAST_UPDATED}</Text>
      <Text className="mt-3 text-base leading-6 text-gray-700">
        This statement explains what information JobSwipe collects, how it is used and the
        choices you have, including deleting your account.
      </Text>
      {SECTIONS.map((s) => (
        <View key={s.heading} className="mt-6">
          <Text accessibilityRole="header" className="text-lg font-bold text-gray-900">
            {s.heading}
          </Text>
          {s.body ? <Text className="mt-2 text-base leading-6 text-gray-700">{s.body}</Text> : null}
          {s.bullets?.map((b) => (
            <View key={b} className="mt-2 flex-row">
              <Text className="mr-2 text-base leading-6 text-gray-700">•</Text>
              <Text className="flex-1 text-base leading-6 text-gray-700">{b}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
