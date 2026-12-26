// The features, in the page's order: one file each, one line here.
//
// A feature's file holds plain data:
//   id, title, text (its paragraphs), shows (the clip or picture in words, for
//     people who can't see it)
//   wide: under the text at full width; otherwise beside it
//   details: more to read under it, each with a title and either text (its
//     paragraphs) or table (its rows, the headings first), and video, the name
//     of a film with sound in clips/, which no tool here records
//   crop, pad: the element to record, and the room to keep round it, in px
//   start: where its demo starts (openAt in demo/session.js)
//   play: what its clip does (build/play.mjs), which is also its check
//   picture: a still in place of a clip, with no demo; scale makes the app
//     bigger in it, and beside names a second picture shown next to it
//   retired: the app no longer has it; live is then its own copy of the app
import sidebar from './sidebar.js';
import orchestrators from './orchestrators.js';
import panes from './panes.js';
import headers from './headers.js';
import stages from './stages.js';
import menus from './menus.js';
import questions from './questions.js';
import diffs from './diffs.js';
import merges from './merges.js';
import files from './files.js';
import voice from './voice.js';
import shell from './shell.js';
import floating from './floating.js';
import drop from './drop.js';
import history from './history.js';
import links from './links.js';
import projects from './projects.js';
import running from './running.js';
import tips from './tips.js';
import load from './load.js';
import empty from './empty.js';
import reconnect from './reconnect.js';
import tabRow from './tab-row.js';
import phone from './phone.js';
import textSize from './text-size.js';
import restore from './restore.js';

export const FEATURES = [
  sidebar, orchestrators, panes, headers, stages, menus, questions, diffs, merges, files, voice, shell, floating, drop, history, links, projects, running, tips, load, empty,
  reconnect, tabRow, phone, textSize, restore,
];
