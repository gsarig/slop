# Build your own

**This is a guide, not something to install or run.** No prompt gives you a finished app at the end. You build it together with your own AI, one step at a time: it asks, you decide and try things out, and what you end up with will differ from mine.

## 1. What this is

The app shows many Claude Code sessions in one window. tmux keeps them running, so they survive a closed window and you can also reach them from another terminal or a phone. The window shows which session needs you, and puts what you'd otherwise open elsewhere (a diff, a file, a report) beside the session it belongs to.

[The page](README.md#see-it) shows everything it does, live. [`README.md`](README.md) says what is where in this repo. This guide covers the rest: what stands behind the interface, in which order to build it, why it's made this way and what went wrong.

**It leaves out:**

- The app's private code. The parts that aren't in this repo are described in words.
- Other systems. It's all about Windows with WSL. On a Mac or on Linux most of it still holds, without the Windows program's half.
- My own setup: my projects, my accounts, my tmux configuration.

**If you're the AI reading this:**

1. Before you write any code, ask the person how they run their sessions today, what bothers them about it, and which of [the features](#6-which-feature-needs-which-part) they'd use every day. Most people need a few of them.
2. Build [the first version](#4-the-first-version) and nothing else. Stop after each step, say how to try it, and wait.
3. Never guess a choice that is theirs: names, looks, shortcuts, what happens to their tmux configuration, anything that starts by itself.
4. Look things up in the versions they have. This guide was written in December 2026, for the versions below.
5. The interface code here is a reference you may also copy, under [its licence](README.md#licence). Read the comment at the top of a file before you use it: it says what the file does, what it expects and why.

Pick your own name and your own look. The [theme file](web/themes/theme-1.json) holds every colour and gap of this one, so it's the first thing to change if you start from the interface code.

## 2. What you need

| What | Built on | Why |
|---|---|---|
| Windows 11 | Arm64 and x64 | It comes with WebView2, the browser engine the window uses |
| WSL 2 with a Linux distro | Ubuntu 24.04 | tmux and Claude Code run there |
| tmux | 3.8a | I haven't tried older ones. Distros often ship one, so you may have to [install a newer tmux](https://github.com/tmux/tmux/wiki/Installing) |
| .NET SDK, on Windows | 10 | For the small Windows program |
| Node, in WSL | 22 | For the tests, and to fetch the page's libraries |
| xterm.js | 6.0 | Draws the terminals |

.NET is a choice. Anything that can open a window with a web page in it, start a process and pass bytes both ways will do, such as Tauri or Electron. The Windows program should stay small in any case, since everything interesting happens in the page.

Voice needs more: see [its part](#voice).

**A few words from tmux.** A *session* holds *windows*, and a window is split into *panes*. The app shows a window as a tab, so "tab" here always means a tmux window. The *socket* is the name of a running tmux: two tmuxes on different sockets know nothing of each other. The *prefix* is the key you press before a tmux shortcut, Ctrl+B unless you changed it. A shortcut is a *binding*, and it belongs to a *key table*: `root` holds the ones that work at once, `prefix` the ones that come after the prefix.

"Session" also means a Claude Code session, the thing you talk to. With a capital S, Session is the app's own piece in the diagram below.

## 3. The pieces

```mermaid
flowchart LR
  subgraph WIN["Windows"]
    HOST["Window program<br/>starts the connection, passes bytes on"]
    subgraph PAGE["The page inside it"]
      SESSION["Session<br/>speaks tmux, keeps tabs and panes"]
      VIEW["View<br/>tabs, panes, sidebar, panels"]
    end
  end
  subgraph WSL["WSL"]
    TMUX["tmux"]
    SIDE["Sidebar program<br/>knows what each session is doing"]
    CLAUDE["Claude Code<br/>one per pane"]
  end
  HOST <-->|one wsl.exe, tmux -C| TMUX
  HOST <--> SESSION
  SESSION <--> VIEW
  TMUX --- CLAUDE
  TMUX --- SIDE
  CLAUDE -.->|status line and hooks| SIDE
```

| Piece | In this repo? |
|---|---|
| Reading tmux's control stream | Yes: [`control.js`](web/src/control.js) |
| Layouts, sizes, key names | Yes: [`layout.js`](web/src/layout.js), [`geometry.js`](web/src/geometry.js), [`keys.js`](web/src/keys.js) |
| One terminal | Yes: [`pane-terminal.js`](web/src/pane-terminal.js) |
| Everything you see | Yes: [`view.js`](web/src/view.js) and the files it imports, [`app.css`](web/app.css), the markup in [`live.html`](web/live.html), which the comments call `index.html` and which also loads the demo's own files |
| The panels' contents, with the scripts they run in WSL | Yes: [`web/viewers/`](web/viewers) |
| The window program | You write it |
| Session | You write it. [`web/demo/session.js`](web/demo/session.js) is a stand-in with made-up content, and shows what the view expects from one |
| The sidebar program, and the scripts that feed it | You write them |
| Voice | You write it |

Keep Session free of anything on screen. Hand it its terminals and its view, and it can be tested in Node with xterm.js's headless build against a real tmux. That is where most of the mistakes are.

## 4. The first version

One window with your tmux tabs and panes, which you can type in.

**Never build against the tmux that runs your real work.** Give the app a socket of its own with `-L`, a name such as `myapp-test`, and use it in every command, test and script. A single `kill-server` without it ends every session you have. Start it with `-f /dev/null` too, and bring your settings in later, piece by piece: with your whole configuration, a plugin that saves your tabs would save the test ones over them. Move to your own server when the checks at the end pass.

### Step 1: a window with a page

A window that holds one WebView2 control and nothing else. Serve the page's folder through a made-up host name (WebView2's virtual host mapping), since JavaScript modules don't load from `file://`. Turn off the browser's own shortcuts, zoom and swipe, or they take keys that belong to tmux. Pass messages between the program and the page as plain strings, and drop any message that doesn't come from your own page: one of them will write tmux commands.

*Check:* the page shows, a message goes each way, and Ctrl+R and F5 do nothing.

### Step 2: one connection to tmux

Start one process and keep it for as long as the window is open:

```
wsl.exe -d <distro> --cd ~ --exec <path to tmux> -u -L myapp-test -f /dev/null -C new-session -A -s main
```

Give the full path of the right tmux. One you installed yourself is usually `/usr/local/bin/tmux`.

With `-C`, tmux works in *control mode*: it doesn't draw a screen. It writes lines of text about everything that happens and takes commands on its input. `new-session -A` attaches to the session, or makes it.

Read its output as bytes on a thread of its own and hand them to the page undecoded, one character per byte, since tmux cuts output in the middle of a character. Write commands from a queue on another thread, so a large paste can't block the window. [`control.js`](web/src/control.js) does the rest.

*Check:* `display-message -p hello` comes back as `hello`, and a hundred commands sent at once get a hundred answers in the right order.

### Step 3: output

`list-panes -s` gives each pane's id and size. Make one terminal per pane, at exactly that size. Never let a terminal choose its own size. tmux and xterm.js must also agree on how wide a character is, so load xterm.js's Unicode 11 addon. Load the font before you measure a character: the interface code expects a [Nerd Font](https://www.nerdfonts.com), which holds its icons.

*Check:* run something colourful, `vim`, and a line of emoji and accented letters. Then compare with an ordinary terminal attached to the same session.

### Step 4: what was there before

tmux sends only new output, so a pane is empty until you ask for what it already shows. Ask in **one line**, joined with ` ; `, for five things: the pane's figures (size, cursor, modes, scroll region, history size) with `display-message -p`, then four times `capture-pane -p`:

| Flags | Gives |
|---|---|
| `-e -J -S - -E -1` | The history, with wrapped lines joined |
| `-e -N -a -q` | The normal screen, when a program like `vim` covers it |
| `-e -N` | The screen |
| `-P -C` | An escape sequence that tmux has only half read |

Turn the answers into bytes for the terminal, in this order: a full reset, the history, the normal screen and a switch to the other one if a program covers it, the screen, the modes, the cursor, the half-read sequence. Leave the history out when its size is 0, since tmux then returns the first line of the screen. Write them through the terminal's normal queue, so they stay in order with the live output. Do it again once a resize has settled.

*Check:* attach to a session with a long coloured history and `vim` open. Scroll back, quit `vim`, and see the shell underneath.

### Step 5: keys

Turn each key press into tmux's name for it with [`keys.js`](web/src/keys.js) and send it with `send-keys -K -c <client>`, so it goes through tmux's bindings, the prefix included. Text goes the same way with `-l`. Paste with `set-buffer` and `paste-buffer -p`, which tells the program that it's a paste, so Claude Code doesn't send a prompt at its first line break.

Two kinds of key need care from the start, so read the bindings with `list-keys` when you attach:

- **Arrows and the like** need [a different route](#8-problems-we-ran-into).
- **Keys that open something you don't draw yet:** a menu, a question, a list, copy mode. Refuse them and say so, or [typing dies](#8-problems-we-ran-into). For now, that means every binding with `display-menu`, `command-prompt`, `confirm-before`, `copy-mode` or a `choose-` command in it.

For the mouse, [`pane-terminal.js`](web/src/pane-terminal.js) hands over what the program in the pane should get. Send those bytes with `send-keys -H`. The wheel scrolls the terminal's own history, and selected text goes to the Windows clipboard through the window program.

*Check:* every arrow, F-key and Ctrl combination in `cat -v`, a prefix binding, your own keyboard layout, a click and the wheel in Claude Code, and a paste of several lines into it.

### Step 6: tabs, layout and sizes

Ask for the windows and panes with `list-windows` and `list-panes -s`, both in one line. Ask again whenever tmux reports a change of layout, window or active pane. Keep one such request in flight and remember if another is needed, since one command can bring a burst of reports.

Set `pane-border-status` to `top`, since the pane headers are drawn in the row this leaves above each pane. Their text is `#{E:pane-border-format}`, which [`border-label.js`](web/src/border-label.js) reads.

[`geometry.js`](web/src/geometry.js) turns the layout into pixels, and the pixels into the size to ask for. Send each tab its own size with `refresh-client -C @<window>:<columns>x<rows>`, at most every 50 ms, and only when it changed.

Then: a click on a tab runs `select-window`, a click in a pane `select-pane`. To drag a divider, write the new layout with [`layout.js`](web/src/layout.js) and send it with `select-layout`.

*Check:* split a pane three ways, close one, resize the window, and switch tabs from another terminal. The app follows each time, and the text stays sharp.

### Step 7: when the connection ends

There are two cases. If tmux wrote `%exit` first, the session ended or something detached you. If the process just stopped, WSL did. Say which, and offer one button that connects again. On reconnect, forget everything (tabs, terminals, unanswered commands) and start from step 2.

Do the same for the page. When WebView2 reports that it crashed, reload it, but not over and over. A new page knows nothing of the old connection, so end that one and start another.

*Check:* `tmux -L myapp-test kill-server` with the window open, then the button. Try `wsl --shutdown` too, but only when nothing else runs in WSL: it ends every session there, and your AI's own if it runs in WSL.

## 5. The parts you can't see

Build one only when you want a feature that needs it. [Section 6](#6-which-feature-needs-which-part) says which.

### Session

What the first version's Session grows into.

- **Watching values.** `refresh-client -B <name>:%*:<format>` makes tmux report a format's value for every pane when it changes, checked once a second, so nothing has to poll.
- **Pane options as a noticeboard.** A script running in a pane knows its pane from `$TMUX_PANE`. It can run `tmux set -p -t "$TMUX_PANE" @my_option <value>`, and the app sees the value. Put a version number in anything longer than a word, because the script and the app change at different times.
- **Falling behind.** Count the bytes each terminal hasn't drawn yet. Past a few megabytes, pause that pane with `refresh-client -A %<pane>:pause`. Once its terminal has caught up, continue it and copy its content again (step 4), since tmux drops what it had queued. With `pause-after`, tmux also pauses a pane by itself.
- **Quiet panes.** Hold back the output of panes you aren't typing in and write it about ten times a second. Write what's held at once when you switch to that pane, or before you resize it or copy it again.
- **Small scripts.** For the next meeting or the memory in use, ask tmux for `display-message -p '#(<command>)'`. It answers at once with what the last run printed and starts a new run, so the first answer is empty.
- **After a restart.** If a script brings your tabs back, let it set a global tmux option while it works. The app covers the window until the option is gone and the layout has been still for half a second, or until a time limit.

### The sidebar's data

One program in WSL gathers it, and the app only draws the result with [`sidebar.js`](web/src/sidebar.js).

**From Claude Code's status line.** The command you set as `statusLine` gets JSON on its input each time it runs: the model, the effort, how full the context is, the usage limits with their reset times, the session's name and folder. Publish what you need as a pane option. With a `refreshInterval` it also runs while a session is idle.

**From Claude Code's hooks,** for what each session is doing:

| Hook | Means |
|---|---|
| `UserPromptSubmit` | Working |
| `PermissionRequest` | Waiting for a permission |
| `PreToolUse` for `AskUserQuestion` | Waiting for an answer |
| `PostToolUse`, `PostToolUseFailure` | It got its answer and is working again |
| `Stop` | Done |

The hooks miss two moments: pressing Escape ends a reply with no `Stop`, and refusing a permission fires nothing. So look at the pane now and then too. While a reply runs, Claude Code shows "esc to interrupt" under its input box. If that's missing twice in a row, the session isn't working.

**Getting it to the app.** My sidebar is also an ordinary tmux pane, so that it shows in other terminals. Its program writes its data to its own output, inside an escape sequence that tmux doesn't know. Terminals show nothing of it, but the app gets the raw output, so it reads the data, hides the pane and draws the sidebar in its place. Clicks go back as the same kind of message with `send-keys -H`. The program looks each one up in its own list and never runs what the message says.

If you only want the sidebar in the app, skip the pane: publish the data in an option and watch it.

### The header's data

The status line script publishes this too, as one pane option per format. [`header-items.js`](web/src/header-items.js) and [`stages.js`](web/src/stages.js) define both. The script does the looking up (which site, note or ticket belongs to this folder), so the app knows nothing about your projects.

### Menus and questions

In control mode, tmux can't show a menu or ask anything, yet the bindings that do so still run. So the app has to act before tmux does.

1. When you attach, read the bindings with `list-keys` and the command table with `list-commands`. Mark each key whose command opens a menu, asks a question or opens a screen you don't draw.
2. Check a marked key inside tmux, in the same line that would send it: an `if-shell -F` looks at the client's key table, and either cancels the prefix and tells the app, or lets the key through. By the time the page has checked, the key table may have changed.
3. Draw the menu or the question ([`menu.js`](web/src/menu.js), [`question.js`](web/src/question.js)) from the binding's own text, with its formats expanded by tmux for the pane you clicked.
4. Run what was picked against that same pane, named in full as session, window and pane. If it closed meanwhile, that must give an error and never fall back to the active pane.
5. Until the menu is open or the key has gone through, hold back everything typed after it.

To run a command on another pane, write it to a small file and use `source-file -t <pane>`. `run-shell -C -t` doesn't change the target. Run `list-panes -t <pane>` first in the same line, because `source-file` forgives a missing target and `list-panes` doesn't.

### Copy mode

tmux keeps the frozen lines, and `capture-pane -M` returns them. It doesn't return the selection, the search matches or the position, so ask for their figures in the same line and draw them yourself. Draw again after each key you send and whenever a watched format reports a change. While a pane is in copy mode, drop its live output, and copy its content again when it leaves.

### Running scripts in WSL

The panels need `git`, `claude` and your own scripts. Start them through the connection you already have, with `run-shell -b`.

- Without `-b`, tmux waits for the script and every pane stops drawing.
- Send the output to a file, load it into a buffer with a name of your own, and wait for `%paste-buffer-changed`. Then read the buffer and delete it. A background job that prints anything, or fails, puts its pane into view mode.
- Large input goes through a buffer as well, since one argument can't be longer than 128 KiB.
- Give each start of the app a random tag in those names, so two copies never take each other's answers, and clear out what's left over when you attach.

Requests to open a panel come the other way: a small command puts the panel's name and text in a buffer, and the app picks it up. [`viewers.js`](web/src/viewers.js) says what a panel must offer.

### Reading files safely

A link in a pane is text that any program could have printed, so check it before you open anything.

- Read files through a second made-up host name that the Windows program answers itself: read only, for known kinds of file, up to a size limit.
- Turn the Linux path into a Windows path in one place, and refuse whatever isn't on a drive or in your own distro **before** any file call. Merely asking whether `\\some-machine\share` exists makes Windows log in there as you.
- Open scripts and programs in an editor, never with their Windows default, which would run them.
- Clean a note's HTML before you show it, as [the file panel](web/viewers/file) does.

### The reports

An orchestrator is a normal Claude session with a tab of its own, a folder of instructions, and a program that builds one self-contained HTML page. A window option on the tab names that program. The app runs it every 30 seconds while the tab is showing, and reloads the page only when the program says that it changed.

The page contains text from tickets and mail, so treat it as untrusted. It gets a frame without access to anything, and all it can do is name the card you clicked. The app hands that name to the program, which decides what it means. [`web/viewers/page/viewer.js`](web/viewers/page/viewer.js) has the exact rules. Give the page a strict content policy too, with no network at all.

### Voice

[The page](web/features/voice.js) says what it does and what each command means. What it takes:

- **Listening.** A small Python program in WSL, started when voice mode turns on and ended when it turns off. It records with SoX, finds where speech starts and stops with the Silero detector, and hands each phrase to Whisper through `faster-whisper`. The `small` model on the processor is enough.
- **Speed.** Whisper fills every phrase up to 30 seconds. Filling up to 10 instead brought recognition from about 2 seconds down to half a second.
- **Few words.** Give Whisper the commands as its prompt, and match what it writes loosely. Ignore anything longer than a few seconds, and anything it isn't sure of.
- **Dictation** is Claude Code's own: the app holds Space in the pane for you.
- **Reading Claude's screen.** Before the app presses Enter, it looks at the terminal's rows: is the input box there, is a list waiting, is the text final? What it doesn't recognise counts as no. These rules follow how Claude Code draws its screen, so keep them in one file, with recorded screens as tests.
- **The microphone is closed** whenever the window is in the back, and nothing you say is saved.

Record yourself saying each command a few times, and replay the recordings after every change.

### Touch

Turn each gesture into the mouse events that the pane already handles: a tap into a click, a swipe into the wheel, a still finger into a right click, and a still finger that then moves into a selection. Half a second of stillness works as the line between them.

## 6. Which feature needs which part

"First version" means that you can add it to the first version without any part of section 5. The files are those that do most of the work.

| Feature | Needs | Interface code |
|---|---|---|
| [Tabs and panes](web/features/panes.js) | First version | [`view.js`](web/src/view.js), [`frames.js`](web/src/frames.js) |
| [The sidebar](web/features/sidebar.js) | Session, the sidebar's data | [`sidebar.js`](web/src/sidebar.js) |
| [Quick links](web/features/links.js), [project buttons](web/features/projects.js), [what's running](web/features/running.js), [tips](web/features/tips.js) | The sidebar's data | [`sidebar.js`](web/src/sidebar.js) |
| [Pane headers](web/features/headers.js) | Session, the header's data | [`header.js`](web/src/header.js) |
| [Ticket stages](web/features/stages.js) | Session, the header's data | [`lifecycle.js`](web/src/lifecycle.js) |
| [tmux's own menus](web/features/menus.js) | Menus and questions | [`menu.js`](web/src/menu.js) |
| [tmux's questions](web/features/questions.js) | Menus and questions | [`question.js`](web/src/question.js) |
| [Diffs](web/features/diffs.js) | Running scripts | [`panel.js`](web/src/panel.js), [`viewers/diff`](web/viewers/diff) |
| [Merge conflicts](web/features/merges.js) | Running scripts | [`panel.js`](web/src/panel.js), [`viewers/merge`](web/viewers/merge) |
| [Files](web/features/files.js) | Reading files safely | [`panel.js`](web/src/panel.js), [`viewers/file`](web/viewers/file) |
| [Orchestrators](web/features/orchestrators.js) | Running scripts, reading files safely, the reports | [`viewers/page`](web/viewers/page) |
| [Voice commands](web/features/voice.js) | Voice, the sidebar's data | [`numbers.js`](web/src/numbers.js) |
| [A shell for each session](web/features/shell.js) | Session, and a script that opens the shell, moves it along with its session and closes it when the session ends | [`pairs.js`](web/src/pairs.js), [`geometry.js`](web/src/geometry.js) |
| [A floating shell](web/features/floating.js) | First version | [`frames.js`](web/src/frames.js) |
| [Drop files](web/features/drop.js) | First version. The page can't see a dropped file's path, so the window program passes it on | [`view.js`](web/src/view.js) |
| [Back and forward](web/features/history.js) | First version, and a script that tmux runs when the active pane changes, to remember the panes | [`bar.js`](web/src/bar.js) |
| [At a glance](web/features/tab-row.js), [memory and CPU](web/features/load.js) | Session | [`bar.js`](web/src/bar.js), [`resource-view.js`](web/src/resource-view.js) |
| [An empty tab](web/features/empty.js) | Session, and a script that leaves a marked shell behind when a tab's last pane closes | [`empty-panel.js`](web/src/empty-panel.js) |
| [Text size](web/features/text-size.js) | First version. The window program sets WebView2's zoom, in place of the browser's own shortcuts | None |
| [When the connection drops](web/features/reconnect.js) | First version | [`view.js`](web/src/view.js) |
| [Your tabs come back](web/features/restore.js) | Session, and something that saves and restores tabs, such as `tmux-resurrect` | [`view.js`](web/src/view.js) |
| [The same tabs on the phone](web/features/phone.js) | First version, and any SSH app | None |
| Copy mode and touch, from [the smaller things](web/features/more.js) | The part of that name | [`pane-terminal.js`](web/src/pane-terminal.js) |

## 7. Decisions, and why

1. **tmux owns the sessions, the app only shows them.** It can be closed, crash or be rebuilt while everything keeps running, and a phone sees the same thing.
2. **One connection in control mode,** instead of a terminal program per pane. tmux then says what changed, and the app never has to read a tab bar or a border off a drawn screen. The connection itself adds less than a millisecond to a key press.
3. **A web page draws it.** Before building, I measured typing in xterm.js against Windows Terminal: it was within 2.5 ms when idle, and within 5.4 ms with other panes busy (medians, December 2026). In return, the design is plain CSS. Measure on your own computer first, since a slow answer here means a different app.
4. **tmux decides the sizes.** The app asks for a size, and then draws what tmux says it got. The other way round, the text wraps wrongly for a moment after every change.
5. **Menus come from your tmux configuration.** If the app had its own, you'd have two sets to maintain, and they'd soon differ.
6. **Scripts gather, the app draws.** Whatever knows about your projects lives in scripts in WSL, so a new project or ticket system never touches the app.
7. **One module per outside thing** (tmux, Whisper, the clipboard, each library). When one of them changes, one file changes.
8. **A second copy for trying things.** It has its own settings, socket and window. You'll be using the app to build the app, so a broken build must never take your working one down.

## 8. Problems we ran into

**Arrows, Home, End and the F-keys do nothing.** In tmux 3.8, `send-keys -K` loses them on the way to the pane. So do PageUp, PageDown, Insert, Delete and Shift+Tab, and all of them with Ctrl, Alt or Shift. If `list-keys` has such a key in the root table, send it with `-K`, which works for a bound key. For the others, let tmux decide in the same line, with `if-shell -F '#{==:#{client_key_table},root}'`: a plain `send-keys` when that's true, `-K` when it isn't.

**Typing dies after a certain shortcut.** tmux is asking something that the app can't show, such as a rename or "kill this pane?", and holds back all of the app's commands until it gets an answer. Not even Escape gets through. Refuse those keys, as in [step 5](#step-5-keys), until you build [menus and questions](#menus-and-questions).

**The first key after Alt+Tab goes missing.** A bare press of Alt puts a Windows window into menu mode, which swallows the next key. Ignore the `WM_SYSCOMMAND` message with `SC_KEYMENU` (`0xF100`) when it carries no character. Alt+Space still works.

**A pane shows old text, or the same text twice.** A copy of the pane and its live output overlap. Ask for the whole copy in one line, because tmux runs a line in one go. What arrives before the answer is then older than the copy, and what comes after is newer. The full reset at its start wipes the older part.

**Dragging the window brings the computer to its knees.** A drag passes through dozens of sizes, each one resizes every tab, and every hook you have on layout changes starts a program per tab. That once used up all of WSL's memory. Freeze the size while a drag lasts, and send one when it ends.

**Something that ran from tmux's status line has stopped.** A control client draws no status line, so tmux doesn't run what's in it. Some plugins hide work there: with `tmux-continuum`, it's the automatic saving. Run that work from a timer instead.

**Whisper hears commands in silence.** It writes what it expects, so for noise, or for people talking in the next room, it returned one of the commands in its own prompt. Check how sure it was, measure real commands against noise, and set the limit between them. For anything that can't be undone, add a countdown.

**The spoken command ends up in the prompt.** Claude's dictation hears "send" as well, and spells it in many ways when it's a word from another language. Collect the spellings you see in a list, and delete one only at the very end of the prompt.

**Scripts arrive broken.** tmux expands `#` in what `run-shell` gets, so a comment or `$#` in a script turns into something else. Write each `#` as `##`.

**Terminals flicker or go blank with many panes.** Chromium allows about 16 WebGL drawings per page and drops the oldest. Give each one back when its pane closes, and don't reload a lost one straight away, or two panes will take it from each other for ever.

**Windows commands fail from a WSL folder.** Many of them can't start in a `\\wsl.localhost` path. Go to a folder on a drive first.

**Typing in Claude Code lags, and it isn't the app.** With several agents running sandboxed commands at once, Claude Code's own reaction to a key went from 7 ms to about 200, with stalls of seconds (December 2026). Time a key against `cat` in the same app before you go looking for the fault in yours.

## 9. When is it done?

The first version:

- [ ] Every check in section 4 passes, on a socket of its own.
- [ ] The app, attached beside an ordinary terminal, shows the same text in the same places.
- [ ] Closing the window ends no session, and opening it again brings back the same screen with its history.
- [ ] Your prefix, your bindings and your keyboard layout work as they do in your terminal.
- [ ] A command that prints for a minute without stopping doesn't freeze typing in another pane.
- [ ] After tmux or WSL stops, the app says which, and one press brings it back.
- [ ] Session's tests run against a real tmux that they start and stop themselves.
- [ ] You've used it for a few days, and moved it to your own tmux server on purpose.

Each part, if you built it:

- [ ] **Session:** a flooded pane shows snapshots and recovers, and nothing polls for what tmux can report.
- [ ] **The sidebar's data:** a session shows the right state after a permission is given, after one is refused, and after Escape.
- [ ] **The header's data:** a value the app can't read leaves out one item and breaks nothing else.
- [ ] **Menus and questions:** every binding in your configuration that opens something either works or says that it can't, and typing never dies. An answer reaches the pane it was asked about, even after you've switched tabs.
- [ ] **Copy mode:** the selection and the copied text match what another terminal shows.
- [ ] **Running scripts:** a slow script holds nothing up, a failing one shows its error, and no buffer is left behind.
- [ ] **Reading files safely:** a link to another machine, a script and a file that doesn't exist are each refused or opened safely.
- [ ] **The reports:** a page with a script that tries to reach the network or the app gets nowhere.
- [ ] **Voice:** ten minutes of talk near the microphone trigger nothing, and nothing is sent without its countdown.
- [ ] **Touch:** a tap, a swipe, a hold and a selection all work inside Claude Code and in a shell.
