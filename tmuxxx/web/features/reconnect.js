export default {
  id: 'reconnect',
  title: 'When the connection drops',
  text: ['If Linux or tmux stops, the app says which one it was and waits. One button connects it again.'],
  shows: 'A message says that WSL stopped. A click on Reconnect brings the sessions back.',
  wide: true,
  start: { pane: '%1', notice: 'wslStopped' },
  play: [
    { wait: 2000, expect: '#notice', text: 'WSL stopped' },
    { click: '#notice-button' },
    { wait: 1500 },
  ],
};
