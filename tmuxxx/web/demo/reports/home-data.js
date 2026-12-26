// The Home report's invented data. The projects are public repos; the plans,
// actions, emails and servers are made up.
const DATA = (() => {
  const plan = (project, kind, title, back) => ({ project, kind, title, date: isoDay(-back), path: `/home/demo/${project.toLowerCase()}/plans/${title.toLowerCase().replaceAll(' ', '-')}.md` });
  const item = (project, title, back) => ({ project, title, date: isoDay(-back), copy: `${project} backlog: ${title}` });
  const action = (project, title, due) => ({ title, due: due === null ? null : isoDay(due), overdue: due !== null && due < 0, copy: `${project} action: ${title}` });
  const email = (project, title, back) => ({ title, date: isoDay(-back), copy: `${project} email: ${title}` });
  return {
    overdue: { item: { project: 'Bills', title: 'Renew the car insurance', due: isoDay(-3) }, more: 1 },
    servers: {
      alert: null, as_of: new Date().toISOString(),
      autopilot: { error: null, failed: false, stale: false, urgent: 0, waiting: 1, last_run: new Date(new Date().setHours(4, 10, 0, 0)).toISOString() },
      problems: [{ level: 'warn', text: 'A certificate runs out in 12 days', sites: ['photos.example'] }],
      fine: 23,
    },
    dayoff: { runs: [{ start: isoDay(9), end: isoDay(12) }] },
    ready: {
      plans: 2, briefs: 1, more: 0,
      items: [plan('Sentinel', 'plan', 'Actions on a schedule', 2), plan('OpenStreetMap', 'plan', 'Import places from a file', 5), plan('meldown', 'brief', 'Three way view for images', 8)],
      groups: [
        { state: 'started', total: 1, items: [plan('publishing-house', 'plan', 'Proofread an EPUB', 1)] },
        { state: 'implemented', total: 2, items: [plan('OpenStreetMap', 'plan', 'Fullscreen button', 1), plan('Sentinel', 'plan', 'Background tabs', 1)] },
      ],
    },
    backlog: {
      open: 27, projects: 4,
      newest: [item('Sentinel', 'Warn when two actions change the same property', 1), item('publishing-house', 'A cover template for paperbacks', 2), item('OpenStreetMap', 'New screenshots for the readme', 4)],
      older: [item('meldown', 'Remember the window size', 71)],
    },
    actions: {
      shown: 5,
      groups: [
        { project: 'Bills', more: 0, later: 3, items: [action('Bills', 'Renew the car insurance', -3), action('Bills', 'Send the invoice for the workshop', 1)] },
        { project: 'Newsletter', more: 1, later: 0, items: [action('Newsletter', 'Check the next issue\'s proof', -1), action('Newsletter', 'Answer the readers\' questions', null)] },
        { project: 'House', more: 0, later: 1, items: [action('House', 'Replace the smoke alarm battery', 5)] },
      ],
    },
    emails: {
      open: 3, unsorted: 0,
      groups: [
        { project: 'Bills', total: 2, items: [email('Bills', 'The insurer asks for the mileage', 1), email('Bills', 'Receipt for the domain renewal', 2)] },
        { project: 'Newsletter', total: 1, items: [email('Newsletter', 'A reader found a typo in issue 4', 0)] },
      ],
    },
    house: { as_of: new Date().toISOString(), actions: 2, router: ['The router has been up for 41 days'], updates: ['e-reader', 'printer'] },
    repos: { as_of: new Date().toISOString(), lines: ['OpenStreetMap: tested up to the current WordPress', '1 pull request waits for a review'], suggestions: 4, repos: 3 },
  };
})();
