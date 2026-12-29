import type { IDoctorAdvice } from '../interfaces/i-doctor-finding.js';

/** The words of `status doctor` about the public address (F50, design part 3 §11). */
export const doctorAddressWords = {
  name: (publicUrl: string): string => `The public address ${publicUrl}`,
  nextStep: 'First do what is said about the public store, then run doctor again.',
  noAnswer: (reason: string): IDoctorAdvice => ({
    problem: `It does not answer (${reason}).`,
    nextStep:
      'Check that the DNS record of this name points at your store, CDN or web server. A new name can take an hour to work.',
  }),
  onlyHere: (reason: string): IDoctorAdvice => ({
    problem: `It does not answer (${reason}). Only the machine itself can open this address, and a container cannot.`,
    nextStep: 'Open it in a browser on the machine.',
  }),
  refused: (status: number): IDoctorAdvice => ({
    problem: `It answers with HTTP ${String(status)} and not with your page.`,
    nextStep:
      'Let everybody read the files of the store at this address: make the bucket public there, or give the CDN the right to read it.',
  }),
  otherPage: {
    problem: 'It shows something else than the page in your store.',
    nextStep: 'Point this address at the store that publishTo in status.yml names.',
  },
  noIndex: {
    problem: 'It does not open the front page: only /index.html does, and / does not.',
    cloudflare:
      'Add a rewrite rule in Cloudflare, under Rules: when the path is /, rewrite it to /index.html.',
    cloudFront: 'Set the default root object of the CloudFront distribution to index.html.',
    other: 'Set index.html as the index page of your store, CDN or web server.',
  },
  notServed: (names: readonly string[]): IDoctorAdvice => ({
    problem: `Files of your page do not open there: ${names.join(', ')}.`,
    nextStep:
      'Send every address to the file with exactly that name in the store, also when it has no ending, such as /history.',
  }),
  wrongType: (names: readonly string[]): IDoctorAdvice => ({
    problem: `Files are sent with the wrong Content-Type: ${names.join(', ')}. Browsers may download them or not use them.`,
    nextStep:
      'Let your store or CDN send the Content-Type that stainlex stored with each file. A web server of your own sends files without an ending as text/html.',
  }),
  wrongCache: (names: readonly string[], seconds: number): IDoctorAdvice => ({
    problem: `The Cache-Control of the page is changed or missing (${names.join(', ')}), so readers may see old news.`,
    nextStep: `Let your store or CDN pass Cache-Control on as it is stored, with max-age=${String(seconds)}. In Cloudflare, set Browser Cache TTL to "Respect Existing Headers".`,
  }),
  noOtherOrigin: (names: readonly string[]): IDoctorAdvice => ({
    problem: `The header Access-Control-Allow-Origin is missing (${names.join(', ')}), so your own site cannot read the status.`,
    nextStep: 'Allow GET from every origin (*) in the CORS settings of your store or CDN.',
  }),
  oldCopy: (minutes: number): IDoctorAdvice => ({
    problem: `It shows an old copy, about ${String(minutes)} minutes behind your store.`,
    nextStep:
      'Empty the cache of your CDN, and let it keep a page no longer than its Cache-Control says.',
  }),
  noNotFound: (status: number): IDoctorAdvice => ({
    problem: `For a page that is not there it answers with HTTP ${String(status)} and not with 404.`,
    nextStep: 'Let your store or CDN send 404.html with the status 404 for a file that is missing.',
  }),
  alwaysOnline: {
    problem:
      'Cloudflare answers for the page. If its setting Always Online is on, readers do not get the last good page while your store is down. The setting cannot be seen from outside.',
    nextStep:
      'Look in Cloudflare under Caching, Configuration, and switch Always Online off. If it is off already, there is nothing to do.',
  },
  notPublished: {
    problem: 'There is no page yet, so only a test file was opened there, and not the front page.',
    nextStep: 'Sign in to the admin, name your page and press Publish. Then run doctor again.',
  },
};
