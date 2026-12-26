export default {
  id: 'restore',
  title: 'Your tabs come back',
  text: ['After a restart, the app waits until tmux has brought your tabs back. If its own window crashes, it reloads by itself and your sessions keep running.'],
  shows: 'The app\'s window with a message in the middle, "Restoring your tabs".',
  wide: true,
  picture: true,
  start: { pane: '%1', notice: 'restoring' },
};
