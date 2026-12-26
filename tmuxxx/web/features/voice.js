export default {
  id: 'voice',
  title: 'Voice commands',
  text: ['I can switch tabs, answer Claude\'s questions and dictate a prompt without touching the keyboard. The microphone button turns voice mode on and off, and while it\'s on, the sidebar lists the commands.'],
  shows: 'A click on the microphone turns it green, and the spoken commands take the place of the tips in the sidebar. A second click turns it off and the tips come back.',
  wide: true,
  details: [
    {
      title: 'Hear it',
      text: ['This is the real app on made-up sessions. The voice isn\'t mine: it\'s an AI voice that the app hears in place of my microphone, and everything on the screen is the app reacting to it.'],
      video: 'voice-real',
    },
    {
      title: 'How it works',
      text: [
        'Whisper, which is free and runs locally on my machine, listens for a handful of spoken commands. It starts with voice mode and stops completely when I turn it off.',
        'The dictation itself is still Claude Code\'s own. The app just starts it and sends the result. If the command word ends up in the text, the app removes it before sending.',
        'When it isn\'t sure which session I meant, it marks its best guess and waits for me to confirm. Before it sends anything, it counts down for a second, so I can still stop it.',
      ],
    },
    {
      title: 'Why Greek',
      text: ['I dictate in English, so I never say a Greek command by accident in a prompt. Plus, they make sense to me, so they\'re easy to remember.'],
    },
    {
      title: 'The commands',
      table: [
        ['Say', 'Meaning', 'What it does'],
        ['πήγαινε', 'go', 'Numbers every session and tab, for when I forget which is which.'],
        ['πήγαινε 2', 'go 2', 'Jumps straight to number 2. I say the numbers in English, but Greek ones work too.'],
        ['πήγαινε off switch', 'go off switch', 'Searches the titles and goes to the session with those words in it. When several fit, only those get a number.'],
        ['διάλεξε 2', 'choose 2', 'Picks the second option of the list Claude shows.'],
        ['γράψε', 'write', 'Starts dictating in Claude\'s prompt.'],
        ['έφυγε', 'off it goes', 'Sends the prompt.'],
        ['παύση', 'pause', 'Stops dictating and keeps the text.'],
        ['άκυρο', 'cancel', 'Stops dictating and drops the text, or stops a prompt that\'s about to be sent.'],
        ['διαγραφή', 'delete', 'Deletes the last word.'],
        ['slash clear', '', 'Types a Claude command, this time in English, and sends it after a second. Others, such as slash model opus, wait for έφυγε.'],
        ['slash exit', '', 'Counts down from five, then closes Claude and its shell.'],
      ],
    },
    {
      title: 'The pen as a remote',
      text: ['My Surface Pen works as a remote too. I click its top button to start dictating, click it again to send, and hold it to cancel. The pen doesn\'t need Whisper, so it works even with voice mode off.'],
    },
  ],
  start: { pane: '%5', low: true },
  play: [
    { wait: 700 },
    { click: '.mic' },
    { wait: 3500, expect: '.sb-hints', text: 'πήγαινε' },
    { click: '.mic' },
    { wait: 1200, expect: '.sb-hints', text: '/compact' },
  ],
};
