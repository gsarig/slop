// The page's own words, and the one place for the app's name.

const REPO = 'https://github.com/gsarig/slop';
const GUIDE = `${REPO}/blob/main/tmuxxx/GUIDE.md`;

// The last section: a prompt for the reader's own AI, and the guide it reads.
export const BUILD = {
  id: 'build',
  title: 'Build your own',
  text: [
    'There\'s nothing here to install. If you\'d like something similar, I wrote a guide that you and your own AI can work through together. It asks, you decide, and you end up with an app that fits the way you work, not a copy of mine.',
    'To start, give your AI this prompt:',
  ],
  prompt: `Help me build my own version of the app described in ${GUIDE}. Read the guide first, and follow its links when you need them. Before you write any code, ask me what I need and how I work. Then build the first version it describes, one step at a time, and let me try each step before you go on.`,
  copy: 'Copy the prompt',
  copied: 'Copied',
  link: { text: 'Read the guide', url: GUIDE },
};

export const SITE = {
  name: 'tmuxxx',
  intro: 'A Windows app for running many Claude Code sessions at once, on top of tmux. I built it for my own daily work.',
  // The second line: its link leads to the section above, and its end differs
  // in a narrow window.
  notPublic: {
    text: 'The app itself isn\'t public, but you can ',
    link: 'build your own',
    wide: '. This is its real interface, running on made-up sessions, so go ahead and click around.',
    narrow: '. This is its real interface, running on made-up sessions. On a wider screen you can click around in it.',
  },
  // The intro's last line, and the post it links to.
  why: {
    text: 'Why I built my own: ',
    post: 'The case for building your own app in the age of AI',
    url: 'https://www.gsarigiannidis.gr/the-case-for-building-your-own-app-in-the-age-of-ai/',
  },
  madeBy: 'Made by Giorgos Sarigiannidis.',
  // One with an icon also stands at the top.
  links: [
    { text: 'Website', url: 'https://gsarigiannidis.gr', icon: 'page/website.svg' },
    { text: 'The code for this page', url: `${REPO}/tree/main/tmuxxx`, icon: 'page/github.svg' },
  ],
  liveTitle: 'The app, live',
  stillAlt: 'The app\'s window: a sidebar with every session, the Work session and the report beside it.',
  taskbarAlt: 'The Windows taskbar, with the app\'s icon: a glowing green prompt on a dark tile.',
  tryLive: 'Try it live',
  play: 'Play the clip',
  pause: 'Pause the clip',
  retired: 'Retired',
  toTop: 'Back to top ↑',
};
