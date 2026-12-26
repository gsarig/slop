# Architecture

The public page shows the app live in a frame, and a clip of each feature recorded from that same app. The app's interface code is a copy, never edited here; the demo's own code stands in for everything behind it.

```mermaid
flowchart TD
  subgraph PAGE["The public page"]
    SITE["Site words<br/>the name, intro, labels, links"]
    LIST["Feature list<br/>the order, one line per feature"]
    FEAT["Feature files, one each<br/>text, start, play, Retired or not"]
    SHELL["Page<br/>draws the intro, menu, sections, list, footer"]
    CLIP["Clip<br/>plays in view, stops on a click"]
    LIVE["Live frame<br/>one app: its size, opens it at a feature"]
    MENU["Menu<br/>marks the section you are in"]
    BAR["Taskbar<br/>a picture of Windows' own, with the app's icon"]
  end
  subgraph DEMO["The live app, in a frame"]
    ENTRY["Demo entry<br/>wires the app's view to the session"]
    SESSION["Scripted session<br/>stands in for tmux"]
    SCENE["Scene<br/>the invented sessions and answers"]
    BUBBLE["Bubble<br/>what the app would do, with a link to its section"]
    JOBS["Viewer answers<br/>recorded diff and merge, both reports"]
    UI["Interface code<br/>the app's own, copied unchanged"]
  end
  subgraph TOOLS["Tools, not part of the page"]
    BROWSER["Browser<br/>starts the server and a headless browser"]
    PLAYER["Player<br/>does a feature's play steps"]
    RECORD["Clip recorder<br/>one video and first picture per feature"]
    FILM["Film<br/>stops the page's clock, takes one frame at a time"]
    CHECKS["Browser checks<br/>every demo, the page, comparison with the app"]
    UPDATE["Update command<br/>copies the interface code, runs the checks"]
  end
  APP["The private app's repo"]
  SHELL --> SITE
  SHELL --> LIST
  LIST --> FEAT
  SHELL -->|one per section| CLIP
  SHELL -->|Try it live| LIVE
  SHELL --> MENU
  SHELL --> BAR
  LIVE -->|live.html?at=feature| ENTRY
  ENTRY -->|start| LIST
  ENTRY --> SITE
  ENTRY --> SESSION
  ENTRY -->|the session's notices| BUBBLE
  BUBBLE -.->|link| SHELL
  ENTRY --> UI
  SESSION --> SCENE
  SESSION --> JOBS
  SESSION --> UI
  RECORD --> BROWSER
  RECORD --> PLAYER
  RECORD --> FILM
  RECORD -->|writes| CLIP
  CHECKS --> BROWSER
  CHECKS --> PLAYER
  PLAYER -->|play| FEAT
  APP --> UPDATE
  UPDATE -->|copies| UI
  UPDATE --> CHECKS
  UPDATE -.->|with --clips| RECORD
```

The interface code, the scripted session, the scene, the viewer answers and the demo entry are what the frame runs. The rest:

| Piece | Why it stands alone |
|---|---|
| Site words | The one place for the app's name |
| Feature list, feature files | Adding or retiring a feature touches its own file and one line |
| Page, Clip, Live frame, Menu, Taskbar | Five jobs that change for different reasons: layout, video playback, frame size and opening, the place in the page, the drawn taskbar |
| Bubble | The demo's own, drawn over the app's copied interface, and the only part of the frame that knows the page round it |
| Browser, Player | Each has two callers, the recorder and the checks |
| Clip recorder | The only code that knows `ffmpeg` |
| Film | The only code that stops a page's clock, so a clip moves evenly however slowly the computer draws it |
| Update command | The only code that knows the app's folder layout |
