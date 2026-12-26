// The Work report's invented data: three clients from fiction, of a made-up
// agency.
const DATA = (() => {
  // A project's key is its name in lower case, which the timesheet goes by.
  const LABELS = { 'memento mori': 'Memento Mori', skynet: 'Skynet', acme: 'ACME' };
  const NAMES = ['Context', 'Spec', 'Plan', 'Build', 'Test', 'PR', 'Review', 'UAT', 'Done'];
  const stages = (current) => NAMES.map((name, i) => [name, i < current ? 'done' : i === current ? 'current' : 'pending']);
  const card = (column, project, ticket, title, more) => ({
    column, project, project_label: LABELS[project], ticket, title, key: ticket, clickable: !!ticket, has_folder: true,
    flagged: false, due: null, next: '', note: '', refs: [], since: null, who: '', stages: [], comms_behind: false, why: '', ...more,
  });
  const monday = -((new Date().getDay() + 6) % 7);
  const days = [0, 1, 2, 3, 4].map((i) => `${plusDays(monday + i).toLocaleDateString('en-GB', { weekday: 'short' })} ${isoDay(monday + i).slice(5)}`);
  const call = (day, h, m, minutes, title, project, organizer) => ({
    title, project, organizer, start: atTime(day, h, m), end: atTime(day, h, m) + minutes * 60,
  });
  const plan = (project, author, date) => ({ project, project_label: LABELS[project], author, date: isoDay(date), week_of: isoDay(monday), stale: false });
  const cards = [
    card('pending', 'acme', 'ACM-31', 'Rocket skates size guide', { flagged: true, due: isoDay(4), next: 'read the size chart the shop sent', why: 'second on the plan, due next' }),
    card('pending', 'skynet', 'SKY-92', 'Terms of service', { has_folder: false, why: 'on the plan' }),
    card('in_progress', 'memento mori', 'MEM-212', 'Countdown calendar', { flagged: true, due: isoDay(1), next: 'Build: step 3 of 5', stages: stages(3), why: 'top of the plan' }),
    card('in_progress', 'skynet', 'SKY-87', 'Off switch', { due: isoDay(6), next: 'Test: checking on real units', stages: stages(4), why: 'on the plan' }),
    card('in_progress', 'memento mori', 'MEM-230', 'Refund policy', { next: 'Spec: one question open', stages: stages(1), why: 'on the plan' }),
    card('waiting', 'memento mori','MEM-198', 'App store description', { who: 'the client', since: isoDay(-6) }),
    card('waiting', 'acme', 'ACM-27', 'Anvil returns', { who: 'the lawyers', since: isoDay(-2) }),
  ];
  return {
    cards,
    top: cards.findIndex((c) => c.ticket === 'MEM-212'),
    projects: Object.entries(LABELS).map(([name, label]) => ({ name, label })),
    counts: { total: 9, mine_done: 3, pending: 2, in_progress: 3, waiting: 2 },
    plans: [plan('memento mori','Iris', monday), plan('skynet', 'Tomas', monday), plan('acme', 'Iris', monday)],
    stale: { plan: false, timesheet: false, calls: false },
    updated: { board: minutesAgo(4) },
    calls: {
      failed: '', updated: minutesAgo(9),
      events: [
        call(0, 10, 0, 15, 'Daily', '', 'Iris'),
        call(0, 12, 30, 45, 'Memento Mori review', 'memento mori', 'Tomas'),
        call(0, 16, 0, 30, 'Skynet weekly', 'skynet', 'Mara'),
        call(1, 10, 0, 15, 'Daily', '', 'Iris'),
        call(1, 14, 0, 60, 'ACME kickoff', 'acme', 'Tomas'),
        call(4, 11, 0, 30, 'Memento Mori: refunds', 'memento mori', 'Tomas'),
      ],
    },
    timesheet: {
      updated: minutesAgo(130), as_of: '', days,
      billable: 19.5, non_billable: 3, allocated: 30,
      projects: [
        { name: 'Memento Mori', days: [4, 3.5, 5, 1, 0], logged: 13.5, allocated: 18 },
        { name: 'Skynet', days: [2, 2.5, 1, 0.5, 0], logged: 6, allocated: 10 },
        { name: 'ACME', days: [0, 0, 0, 0, 0], logged: 0, allocated: 2 },
      ],
      totals: { name: 'Total', days: [6, 6, 6, 1.5, 0], logged: 19.5, allocated: 30 },
      unlogged: { total: 1.75, days: { [days[2]]: 0.75, [days[3]]: 1 } },
    },
    backlog: {
      open: 14, projects: 3,
      newest: [
        { title: 'Skip the reminders on birthdays', project: LABELS['memento mori'], date: isoDay(-1), copy: 'Memento Mori backlog: Skip the reminders on birthdays' },
        { title: 'Let people opt out', project: LABELS.skynet, date: isoDay(-3), copy: 'Skynet backlog: Let people opt out' },
      ],
      older: [{ title: 'Add a snooze button', project: LABELS['memento mori'], date: isoDay(-64), copy: 'Memento Mori backlog: Add a snooze button' }],
    },
    warnings: [],
  };
})();
