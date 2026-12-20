// The Manual: a reference to the script format, for writers. Each example is checked by
// tests/manual.test.js, so an entry can't drift from the parser. A plain script, like the core.
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DialogueManual = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // An example the writer can play or copy. A `bad` one shows a mistake and what Checks says about it.
  const ex = (src, bad) => ({ ex: src.replace(/^\n/, ""), bad: !!bad });

  // Each entry: its chapter, its title, the forms it is written in, then text and examples.
  const MANUAL = [
    // ---------------------------------------------------------------- overview
    { group: "Overview", title: "How a script is read", forms: [], body: [
      `<p>A script is read one line at a time. Blank lines and spaces at the start of a line are
       ignored. What a line does depends on how it starts:</p>
       <table>
         <tr><td><code>#</code></td><td>Section heading</td></tr>
         <tr><td><code>&gt;</code></td><td>Choice</td></tr>
         <tr><td><code>-&gt;</code></td><td>Jump</td></tr>
         <tr><td><code>@</code></td><td>Directive: staging or a consequence</td></tr>
         <tr><td><code>~</code></td><td>Thought</td></tr>
         <tr><td><code>//</code></td><td>Note, ignored by the game</td></tr>
         <tr><td>anything else</td><td>Dialogue line, <code>SPEAKER: text</code></td></tr>
       </table>
       <p>Inside lines, square-bracket tags such as <code>[shake]</code> animate the text, and
       angle-bracket tags such as <code>&lt;b&gt;</code> style it.</p>`,
      ex(`
# opening
SHERIFF: You picked the wrong town, stranger.
~ He hasn't drawn yet.
> "Just passing through." -> passing
> "I came for you." -> END

# passing
@tag polite
SHERIFF: Nobody's just passing.
-> END`)
    ]},

    // ---------------------------------------------------------------- lines
    { group: "Lines", title: "Dialogue line", forms: ["SPEAKER: text"], body: [
      `<ul>
         <li>One line of the script is one line on screen. The player presses a key to see the next.</li>
         <li>The speaker is everything before the first colon. Colons later in the line are part of the text.</li>
         <li>A line with no text is allowed but warned: it still takes a press.</li>
         <li>A line with no colon is an error and is left out.</li>
       </ul>`,
      ex(`
SHERIFF: Evening, stranger.
{PLAYER}: Evening.
SHERIFF: Ten paces: same as always.`)
    ]},

    { group: "Lines", title: "Speakers", forms: ["{PLAYER}", "{ENEMY}", "NAME"], body: [
      `<ul>
         <li><code>{PLAYER}</code> is the player.</li>
         <li><code>{ENEMY}</code> is whoever the player is about to duel. Use it when one scene should
             work for any opponent. It needs no Cast entry.</li>
         <li>Any other name is a <b>speaker key</b>. It must match a name in the <b>Cast</b> tab, which
             mirrors the game's speaker list. Write it the same way every time; capitals by habit.</li>
         <li>In the game, a line shows in a bubble over the speaker's body. A speaker with no body in
             the scene shows as a subtitle with their name instead.</li>
       </ul>`,
      ex(`
{ENEMY}: You're the one they talk about.
{PLAYER}: Depends who's talking.`)
    ]},

    { group: "Lines", title: "Thought", forms: ["~ text"], body: [
      `<ul>
         <li>The player thinking. Shown at the bottom of the screen with no bubble and no name.</li>
         <li>Always the player's. Text effects and colour work as in any line.</li>
       </ul>`,
      ex(`
SHERIFF: Nobody leaves town tonight.
~ His hand hasn't moved from his holster.
{PLAYER}: Wasn't planning to.`)
    ]},

    { group: "Lines", title: "Note", forms: ["// text"], body: [
      `<ul>
         <li>Ignored by the game. For directions, reminders and anything else for other writers.</li>
         <li>Must be the whole line. <code>//</code> in the middle of a dialogue line is part of what's said.</li>
       </ul>`,
      ex(`
// The Sheriff sounds tired here, not angry.
SHERIFF: Go home, kid.`)
    ]},

    // ---------------------------------------------------------------- structure
    { group: "Structure", title: "Section", forms: ["# name"], body: [
      `<ul>
         <li>Starts a section and names it, so choices and jumps can lead there.</li>
         <li>Names are one word; use underscores, as in <code># back_down</code>. Each name must be unique.</li>
         <li>Lines before the first heading form an unnamed opening section.</li>
         <li>A section with no jump runs on into the next section down. After the last section, the
             conversation ends.</li>
         <li>A section nothing can lead to, or one with nothing in it, is flagged.</li>
       </ul>`,
      ex(`
# opening
SHERIFF: Leaving already?

# farewell
SHERIFF: Then go. And don't come back.
-> END`)
    ]},

    { group: "Structure", title: "Jump", forms: ["-> name", "-> END"], body: [
      `<ul>
         <li>Goes to the named section when this section's lines are done. <code>-&gt; END</code> ends
             the conversation.</li>
         <li>Goes at the end of a section. Only the first jump in a section counts.</li>
         <li>A jump to a name that doesn't exist is an error.</li>
       </ul>`,
      ex(`
# opening
SHERIFF: Leaving already?
-> farewell

# farewell
SHERIFF: Then go.
-> END`)
    ]},

    // ---------------------------------------------------------------- choices
    { group: "Choices", title: "Choice", forms: ["> text -> name", "> text"], body: [
      `<ul>
         <li>An option for the player. Choices go at the end of a section, and appear once its last
             line is fully shown.</li>
         <li>The text after the last <code>-&gt;</code> is where the choice leads. With no
             <code>-&gt;</code>, it carries on into the next section.</li>
         <li>Quote marks are just text. Effects and colour work in choices.</li>
       </ul>`,
      ex(`
# opening
SHERIFF: Well? Say something.
> "Just passing through." -> passing
> "I came for you." -> threat

# passing
SHERIFF: Nobody's just passing.
-> END

# threat
SHERIFF: Then let's get to it.
-> END`)
    ]},

    { group: "Choices", title: "Conditions", forms: ["> [tag] text -> name", "> [!tag] text -> name", "> [seen:file] text -> name"], body: [
      `<ul>
         <li><code>[tag]</code> shows the choice only if that tag is set; <code>[!tag]</code> only if
             it isn't. Tags are set with <code>@tag</code>.</li>
         <li><code>[seen:file]</code> shows it once the conversation in that file has played.
             Only conversations the game plays once, such as a hub character's story beats, count.</li>
         <li>If every choice in a section is hidden, the section carries on as if it had none.</li>
         <li>A condition on a tag no line in the file sets is warned: it's usually a typo.</li>
       </ul>`,
      ex(`
# order
@tag met_sheriff
SHERIFF: What'll it be?
> [met_sheriff] "Same as last time." -> END
> [!met_sheriff] "Whiskey." -> END`)
    ]},

    { group: "Choices", title: "Timer", forms: ["@timer SECONDS -> name"], body: [
      `<ul>
         <li>Gives the player that long to choose. A bar runs down under the choices; when it empties,
             the conversation goes to the named section.</li>
         <li>The clock starts when the choices appear. One timer per section.</li>
         <li>Like other consequences, it can be written anywhere in the section.</li>
       </ul>`,
      ex(`
# standoff
@timer 4 -> too_slow
SHERIFF: Draw, or walk away. Choose.
> Draw. -> END
> Walk away. -> END

# too_slow
SHERIFF: Too slow, stranger.
-> END`)
    ]},

    // ---------------------------------------------------------------- consequences
    { group: "Consequences", title: "Tags", forms: ["@tag name", "@untag name"], body: [
      `<ul>
         <li><code>@tag</code> makes the game remember something; <code>@untag</code> forgets it.
             Tags last beyond the conversation, so other conversations can read them.</li>
         <li>They take effect the moment their section starts, wherever they're written in it.</li>
         <li>One word each. A tag named after a text effect (<code>shake</code>, <code>wave</code>…)
             is an error: a condition on it would read as the effect.</li>
       </ul>`,
      ex(`
# been_here
@tag met_sheriff
SHERIFF: I'd remember a face like yours.`)
    ]},

    { group: "Consequences", title: "Perk", forms: ["@perk Name"], body: [
      `<ul>
         <li>Makes the upcoming opponent tougher. For conversations before a duel.</li>
         <li>Perks: Scattershot, Fly, NineLives, Syncopation. Any other name is an error.</li>
         <li>Takes effect when its section starts.</li>
       </ul>`,
      ex(`
# insult
@perk Scattershot
{PLAYER}: You talk a lot for a dead man.
SHERIFF: Ten paces. Now.
-> END`)
    ]},

    { group: "Consequences", title: "Grant", forms: ["@grant Name"], body: [
      `<ul>
         <li>Gives the player an upgrade. For conversations after a duel or in the hub; before a duel
             it's ignored.</li>
         <li>The name must match an upgrade in the game. Only Unity's check can confirm it.</li>
         <li>Takes effect when its section starts.</li>
       </ul>`
    ]},

    // ---------------------------------------------------------------- staging
    { group: "Staging", title: "Move", forms: ["@move NAME to MARK", "@move NAME to home", "@move NAME to MARK &"], body: [
      `<ul>
         <li>Walks NAME to a mark. They face the way they walk, and drop any held pose.</li>
         <li>The next line waits until they arrive. A trailing <code>&amp;</code> lets the
             conversation carry on while they walk.</li>
         <li>NAME is the same speaker key the lines use.</li>
       </ul>`,
      ex(`
{PLAYER}: Come closer.
@move SHERIFF to center
SHERIFF: Close enough?
@move SHERIFF to home &
SHERIFF: Didn't think so.`)
    ]},

    { group: "Staging", title: "Enter", forms: ["@enter NAME from left to MARK", "@enter NAME from right to MARK"], body: [
      `<ul>
         <li>NAME waits off screen on that side from the start of the conversation, then walks in to
             the mark when this line runs. Waits like <code>@move</code>, and takes <code>&amp;</code> too.</li>
         <li>If NAME is already on screen, it acts as a <code>@move</code>.</li>
         <li>An <code>@enter</code> on only some branches is warned: on the others, NAME stays off
             screen until the conversation ends.</li>
       </ul>`,
      ex(`
{PLAYER}: Quiet out here.
@enter SHERIFF from right to center
SHERIFF: Not for long.`)
    ]},

    { group: "Staging", title: "Exit", forms: ["@exit NAME to left", "@exit NAME to right", "@exit NAME to right &"], body: [
      `<ul>
         <li>Walks NAME off screen on that side. Waits like <code>@move</code>, and takes <code>&amp;</code> too.</li>
         <li>A later <code>@enter</code> brings them back, from whichever side it names.</li>
         <li>Before a duel, the end-of-conversation walk brings everyone home, so a duellist who left
             walks back in. In the hub they stay gone until the hub reloads.</li>
       </ul>`,
      ex(`
SHERIFF: I'll be waiting.
@exit SHERIFF to right
~ Finally, some peace.
@enter SHERIFF from left to center
SHERIFF: Forgot my hat.`)
    ]},

    { group: "Staging", title: "Face", forms: ["@face NAME left", "@face NAME right"], body: [
      `<ul>
         <li>Turns NAME at once. They keep facing that way until they next walk.</li>
       </ul>`,
      ex(`
SHERIFF: Take your mark.
@face SHERIFF right
~ He turned his back on me.
@face SHERIFF left`)
    ]},

    { group: "Staging", title: "Pose", forms: ["@pose NAME POSE", "@pose NAME POSE flash", "@pose NAME idle"], body: [
      `<ul>
         <li>Shows a pose from NAME's art and holds it until another pose, a walk, or
             <code>@pose NAME idle</code>.</li>
         <li><code>flash</code> shows it briefly and settles back. The conversation doesn't wait.</li>
         <li>Common poses: <code>idle</code>, <code>shoot</code>, <code>bark</code>, <code>scared</code>.
             The artist can add more. A pose the art doesn't have is skipped with a warning in Unity.</li>
         <li>This tool can't see the art, so the Stage shows the pose's name above the character.</li>
       </ul>`,
      ex(`
@pose SHERIFF bark flash
SHERIFF: Hah!
@pose SHERIFF shoot
SHERIFF: Don't make me use this.
@pose SHERIFF idle`)
    ]},

    { group: "Staging", title: "Wait", forms: ["@wait SECONDS", "@wait 0"], body: [
      `<ul>
         <li>Hides the line on screen, bubble or subtitle, and waits that many seconds before the next one.</li>
         <li>Presses do nothing while it waits, so the player can't skip the beat.</li>
         <li><code>@wait 0</code> just hides the line and carries straight on.</li>
         <li>Unlike <code>[pause]</code>, which holds mid-line with the text still up, this clears it.</li>
       </ul>`,
      ex(`
SHERIFF: You hear that?
@wait 1.5
SHERIFF: ...Me neither.`)
    ]},

    { group: "Staging", title: "Marks and home", forms: ["far_left", "outer_left", "left", "center_left", "center", "center_right", "right", "outer_right", "far_right", "home"], body: [
      `<ul>
         <li>Marks are named spots in the game scene. The duel scene has nine, left to right:
             <code>far_left</code>, <code>outer_left</code>, <code>left</code>, <code>center_left</code>,
             <code>center</code>, <code>center_right</code>, <code>right</code>, <code>outer_right</code> and
             <code>far_right</code>. <b>move ▾</b> and <b>enter ▾</b> offer them. Others depend on the scene,
             so ask whoever builds it.</li>
         <li><code>home</code> is a character's own spot: their duel position, or where they stand in the hub.
             Everyone starts there unless they <code>@enter</code>.</li>
         <li>A mark that doesn't exist is skipped with a warning in Unity, and the character stays put.</li>
         <li>When a conversation before a duel ends, everyone walks home on their own.</li>
       </ul>`
    ]},

    { group: "Staging", title: "Running order", forms: [], body: [
      `<ul>
         <li><b>Staging</b> (<code>@move</code>, <code>@enter</code>, <code>@exit</code>, <code>@face</code>,
             <code>@pose</code>) and <code>@wait</code> happen exactly where they're written, between the lines around them.</li>
         <li><b>Consequences</b> (<code>@tag</code>, <code>@untag</code>, <code>@perk</code>,
             <code>@grant</code>, <code>@timer</code>) happen the moment the section starts, wherever
             they're written.</li>
         <li>Staging written after a section's last line happens before its choices appear.</li>
       </ul>`,
      ex(`
# reveal
SHERIFF: Let me show you something.
@pose SHERIFF shoot
@tag saw_gun
SHERIFF: Still want to dance?`),
      `<p>The pose appears after the first line; the tag was set before either line showed.</p>`
    ]},

    // ---------------------------------------------------------------- text
    { group: "Text", title: "Motion effects", forms: ["[shake]text[/shake]", "[shake=2.5]text[/shake]"], body: [
      `<table>
         <tr><td><code>[shake]</code></td><td>Jitters.</td></tr>
         <tr><td><code>[wave]</code></td><td>Ripples along the line.</td></tr>
         <tr><td><code>[wobble]</code></td><td>Rocks each letter.</td></tr>
         <tr><td><code>[jump]</code></td><td>Letters hop.</td></tr>
         <tr><td><code>[impact]</code></td><td>Hits hard as the words appear, then settles.</td></tr>
       </table>
       <ul>
         <li>The number sets strength; 1 if left out.</li>
         <li>Close every tag. An unclosed one runs to the end of the line, with a warning. An unknown
             tag is an error.</li>
         <li>Work in lines, thoughts and choices. The toolbar's Motion buttons wrap a selection.</li>
       </ul>`,
      ex(`
SHERIFF: [shake]Get out of my town.[/shake]
SHERIFF: [wave]Easy now...[/wave]
SHERIFF: [wobble=1.5]I've had a few.[/wobble]
SHERIFF: [jump]Ha! Ha![/jump]
SHERIFF: Then [impact=3]DRAW[/impact].`)
    ]},

    { group: "Text", title: "Timing", forms: ["[pause=SECONDS]", "[speed=N]text[/speed]"], body: [
      `<ul>
         <li><code>[pause=0.6]</code> stops the typing there for that many seconds. No closing tag.</li>
         <li><code>[speed=0.5]</code> types slower; above 1 is faster. Close it with <code>[/speed]</code>.</li>
         <li>The toolbar's pause button holds ready-made lengths. A set named after a speaker is picked
             when the cursor is on their line.</li>
       </ul>`,
      ex(`
SHERIFF: Ten paces.[pause=0.6] Then we turn.
SHERIFF: [speed=0.4]Real... slow...[/speed] Like that.`)
    ]},

    { group: "Text", title: "Colour and style", forms: ["<color=#c81e1e>text</color>", "<b>text</b>", "<i>text</i>", "\\["], body: [
      `<ul>
         <li>Colour, bold and italic. The <b>Colour</b> tab picks a colour and checks it's readable in
             the game.</li>
         <li><code>\\[</code> shows a real square bracket, which would otherwise start a tag.</li>
       </ul>`,
      ex(`
SHERIFF: You picked the <color=#c81e1e>wrong town</color>.
SHERIFF: I said <b>now</b>, <i>stranger</i>.
SHERIFF: Room \\[3] is yours.`)
    ]},

    // ---------------------------------------------------------------- reference
    { group: "Reference", title: "Checks", forms: [], body: [
      `<p>The <b>Checks</b> tab lists anything that looks wrong; click one to jump to its line. Red
       is broken or left out of the game. Amber is probably a mistake. The margin's line numbers
       turn the same colours. Common ones:</p>`,
      ex(`
SHERIFF: Evening.
SHERIFF Get out of my town.`, true),
      ex(`
SHERIFF: Leave.
-> goodbye`, true),
      ex(`
SHERIFF: [shake]Run!`, true),
      ex(`
@move SHERIFF center
SHERIFF: Stay right there.`, true)
    ]},

    { group: "Reference", title: "Keyboard", forms: [], body: [
      `<table>
         <tr><td><kbd>Space</kbd> / <kbd>Enter</kbd></td><td>Next line on the Stage (outside the script)</td></tr>
         <tr><td><kbd>Ctrl</kbd>+<kbd>Enter</kbd></td><td>Play from the line the cursor is on</td></tr>
         <tr><td><kbd>Ctrl</kbd>+<kbd>S</kbd></td><td>Save the file to the project (local mode only)</td></tr>
         <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd></td><td>Undo</td></tr>
         <tr><td><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd></td><td>Redo</td></tr>
         <tr><td><kbd>Ctrl</kbd>+<kbd>B</kbd> / <kbd>Ctrl</kbd>+<kbd>I</kbd></td><td>Bold / italic the selection</td></tr>
         <tr><td><kbd>1</kbd>–<kbd>9</kbd></td><td>With the pause panel open, insert that pause</td></tr>
         <tr><td><kbd>Esc</kbd></td><td>Close the Manual or a panel</td></tr>
       </table>`
    ]},

    { group: "Reference", title: "Into the game", forms: [], body: [
      `<ol>
         <li>Name the file in the <b>File</b> box. The game finds conversations by this name.</li>
         <li>Press <b>Download .txt</b>.</li>
         <li>Put the file in the game project at <code>Assets/Resources/Dialogue/</code>.</li>
         <li>In Unity, run <b>TenPaces &gt; Validate Dialogue</b>. It runs these checks plus those only
             the game can do, such as upgrade names.</li>
       </ol>
       <p>Work saves in this browser only. The Cast list stays here too; the game's own list lives in Unity.</p>
       <p><b>Local mode.</b> Started from the game project's <code>Tools/DialogueEditor</code>, the Desk opens
          the project's dialogue files directly. Pick a file in the <b>Files</b> list and press <b>Save</b> or
          <kbd>Ctrl</kbd>+<kbd>S</kbd>; there is nothing to download or copy. Renaming a file updates whatever
          refers to it. The Cast tab then shows the game's own speakers, and Checks also looks across the whole
          project: duplicate IDs, <code>[seen:…]</code> gates to missing files, and tags no script sets.</p>`
    ]}
  ];

  return { MANUAL };
});
