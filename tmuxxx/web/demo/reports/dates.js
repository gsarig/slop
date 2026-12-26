// The reports' day: whenever they are opened, it is the last Thursday, just
// before noon. A work day is then half over, with calls behind it and ahead,
// and the tab row's next meeting (scene.js) is always the next one here too.
// The clock runs on from there.
const pad2 = (n) => String(n).padStart(2, '0');
const RealDate = Date;
const OPENED = [11, 52];
const behind = (() => {
  const d = new RealDate();
  d.setDate(d.getDate() - ((d.getDay() + 3) % 7));
  return RealDate.now() - d.setHours(...OPENED, 0, 0);
})();
// In place of the browser's, so no line of the reports needs to know.
window.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [RealDate.now() - behind]));
  }

  static now() {
    return RealDate.now() - behind;
  }
};

const plusDays = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
};
// "2026-12-25", n days from that Thursday.
const isoDay = (n) => {
  const d = plusDays(n);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
// Epoch seconds of a time of day, n days from it.
const atTime = (n, h, m = 0) => Math.round(plusDays(n).setHours(h, m, 0, 0) / 1000);
const minutesAgo = (n) => Math.round(Date.now() / 1000) - n * 60;
