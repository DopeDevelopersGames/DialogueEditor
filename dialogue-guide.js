// The Guide: short lessons on the script format, for writers. Each example is checked by
// tests/guide.test.js, so a lesson can't drift from the parser. A plain script, like the core.
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DialogueGuide = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // An example the writer can play or copy. A `bad` one shows a mistake and what Checks says about it.
  const ex = (src, bad) => ({ ex: src.replace(/^\n/, ""), bad: !!bad });

  const GUIDE = [
    // ---------------------------------------------------------------- basics
    { group: "Basics", title: "Start here", body: [
      `<p>A conversation is a plain text file. Each line of dialogue is one line of the script: who is
       talking, a colon, then what they say. The player presses a key to see the next line.</p>`,
      ex(`
SHERIFF: Evening, stranger.
{PLAYER}: Evening.
SHERIFF: Ten paces, then. Same as always.`),
      `<p>Press <b>Play</b> on the example to see it on the Stage, then press <b>Space</b> to move
       through it. To try it in your own script, press <b>Copy into script</b>.</p>
       <p>On your own script, <b>Play scene</b> starts from the top. <b>Play from line</b>
       (<kbd>Ctrl</kbd>+<kbd>Enter</kbd>) starts at the line your cursor is on.</p>`
    ]},

    { group: "Basics", title: "Who's talking", body: [
      `<p>The name before the colon is a <b>speaker key</b>. Write it the same way every time, in
       capitals. It has to match a name in the <b>Cast</b> tab, which is this tool's copy of the
       game's speaker list. A name that isn't there shows as a warning in <b>Checks</b>.</p>
       <p>Two names are special:</p>
       <ul>
         <li><code>{PLAYER}</code> is the player.</li>
         <li><code>{ENEMY}</code> is whoever the player is about to duel. Use it when one scene
             should work for any opponent.</li>
       </ul>`,
      ex(`
{ENEMY}: You're the one they talk about.
{PLAYER}: Depends who's talking.`)
    ]},

    { group: "Basics", title: "Thoughts", body: [
      `<p>A line starting with <code>~</code> is the player thinking. It shows at the bottom of the
       screen with no speech bubble and no name. Thoughts always belong to the player.</p>`,
      ex(`
SHERIFF: Nobody leaves town tonight.
~ His hand hasn't moved from his holster.
{PLAYER}: Wasn't planning to.`)
    ]},

    { group: "Basics", title: "Sections and jumps", body: [
      `<p>A line starting with <code>#</code> begins a <b>section</b> and gives it a name. Names are one
       word; use underscores for more, as in <code># back_down</code>.</p>
       <p>When a section's lines run out, the conversation carries on into the next section down.
       To go somewhere else, end the section with a jump:</p>
       <ul>
         <li><code>-&gt; name</code> jumps to that section.</li>
         <li><code>-&gt; END</code> ends the conversation.</li>
       </ul>`,
      ex(`
# opening
SHERIFF: Leaving already?

# farewell
SHERIFF: Then go. And don't come back.
-> END`),
      `<p>Here <code>opening</code> has no jump, so it runs straight into <code>farewell</code>.
       You only need sections where a choice or a jump has to land.</p>`
    ]},

    { group: "Basics", title: "Choices", body: [
      `<p>A line starting with <code>&gt;</code> is a choice. The player sees the text and picks one.
       The <code>-&gt; name</code> after it says which section that choice leads to.</p>
       <p>Choices go at the end of a section, after its lines. Quote marks are just part of the
       text, so use them when the choice is something the player says.</p>`,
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
-> END`),
      `<p>A choice with no <code>-&gt;</code> carries on into the next section. That's useful when
       the choice changes what the player says, not where the scene goes.</p>`
    ]},

    // ---------------------------------------------------------------- choices and memory
    { group: "Choices and memory", title: "Remembering choices", body: [
      `<p><code>@tag name</code> lets the game remember something. Later, in this conversation or
       another, a choice can depend on it:</p>
       <ul>
         <li><code>&gt; [name] text</code> only appears if the tag is set.</li>
         <li><code>&gt; [!name] text</code> only appears if it isn't.</li>
         <li><code>@untag name</code> forgets it again.</li>
       </ul>
       <p>A tag sets the moment its section starts, wherever you write it in the section.</p>`,
      ex(`
# opening
SHERIFF: You ever been here before?
> "Once." -> been_here
> "Never." -> order

# been_here
@tag met_sheriff
SHERIFF: I'd remember.

# order
SHERIFF: What'll it be?
> [met_sheriff] "Same as last time." -> END
> [!met_sheriff] "Whiskey." -> END`),
      `<p>Tags are single words. Don't name one after a text effect (<code>shake</code>,
       <code>wave</code> and so on); Checks will stop you.</p>
       <p>Conversations the game plays only once, such as a hub character's story beats, leave a tag
       when they finish. It's named <code>seen:</code> plus the file name, so
       <code>&gt; [seen:sheriff_intro] text</code> appears after that scene has played.</p>`
    ]},

    { group: "Choices and memory", title: "Timed choices", body: [
      `<p><code>@timer 4 -&gt; name</code> gives the player 4 seconds to choose. A bar runs down
       under the choices. When it empties, the scene jumps to that section. The clock starts when
       the choices appear, so slow readers aren't punished.</p>`,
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

    { group: "Choices and memory", title: "Changing the duel", body: [
      `<p>Two lines change the game itself. Like tags, they happen when their section starts.</p>
       <ul>
         <li><code>@perk Scattershot</code> makes the next opponent tougher. Use it before a duel.
             The perks are Scattershot, Fly, NineLives and Syncopation.</li>
         <li><code>@grant Name</code> gives the player an upgrade. Use it after a duel or in the hub,
             never before a duel. The name must match an upgrade in the game; only Unity can check
             that.</li>
       </ul>`,
      ex(`
# insult
@perk Scattershot
{PLAYER}: You talk a lot for a dead man.
SHERIFF: Ten paces. Now.
-> END`),
      `<p>Here, picking the insult makes the Sheriff fight harder.</p>`
    ]},

    // ---------------------------------------------------------------- on stage
    { group: "On stage", title: "Moving people", body: [
      `<p>The characters stand in the scene. Each starts at <b>home</b>, their spot for the duel.
       These lines move them, and run exactly where you write them:</p>
       <ul>
         <li><code>@move NAME to MARK</code> walks them to a mark. The next line waits until
             they arrive.</li>
         <li><code>@enter NAME from right to MARK</code> starts them off screen on that side
             (<code>left</code> or <code>right</code>) and walks them in.</li>
         <li><code>@face NAME left</code> turns them on the spot.</li>
       </ul>
       <p>Add <code>&amp;</code> at the end of a <code>@move</code> or <code>@enter</code> to keep
       talking while they walk.</p>`,
      ex(`
{PLAYER}: Quiet out here.
@enter SHERIFF from right to center
SHERIFF: Not for long.
@move SHERIFF to home &
SHERIFF: Take your mark.
@face SHERIFF right
~ He turned his back on me.
@face SHERIFF left`),
      `<p>NAME is the same speaker key the lines use. Marks are named spots in the game scene.
       <code>left</code>, <code>center</code> and <code>right</code> always exist; ask whoever builds
       the scene about others. <code>home</code> means their starting spot.</p>
       <p>When a conversation before a duel ends, everyone walks home on their own.</p>`
    ]},

    { group: "On stage", title: "Poses", body: [
      `<p><code>@pose NAME POSE</code> shows a pose from the character's art and holds it until
       another pose, a walk, or <code>@pose NAME idle</code>. Put <code>flash</code> at the end for a
       quick gesture that settles straight back.</p>`,
      ex(`
@pose SHERIFF bark flash
SHERIFF: Hah!
@pose SHERIFF shoot
SHERIFF: Don't make me use this.
@pose SHERIFF idle
SHERIFF: Didn't think so.`),
      `<p>Poses most characters have are <code>idle</code>, <code>shoot</code>, <code>bark</code> and
       <code>scared</code>; the artist can add more. This tool can't see the art, so the Stage shows
       the pose's name above the character. Unity warns if a pose doesn't exist.</p>`
    ]},

    { group: "On stage", title: "When things happen", body: [
      `<p>Lines starting with <code>@</code> come in two kinds:</p>
       <ul>
         <li><b>Staging</b> (<code>@move</code>, <code>@enter</code>, <code>@face</code>,
             <code>@pose</code>) happens exactly where it's written, between the lines around it.</li>
         <li><b>Everything else</b> (<code>@tag</code>, <code>@untag</code>, <code>@perk</code>,
             <code>@grant</code>, <code>@timer</code>) happens the moment the section starts, wherever
             it's written.</li>
       </ul>`,
      ex(`
# reveal
SHERIFF: Let me show you something.
@pose SHERIFF shoot
@tag saw_gun
SHERIFF: Still want to dance?`),
      `<p>The pose appears after the first line. The tag was set before either line showed.</p>`
    ]},

    // ---------------------------------------------------------------- text
    { group: "Text", title: "Making words move", body: [
      `<p>Wrap words in a tag to make them move. Open it with <code>[name]</code> and close it with
       <code>[/name]</code>:</p>
       <ul>
         <li><code>[shake]</code> jitters.</li>
         <li><code>[wave]</code> ripples along the line.</li>
         <li><code>[wobble]</code> rocks each letter.</li>
         <li><code>[jump]</code> makes letters hop.</li>
         <li><code>[impact]</code> hits hard as the words appear, then settles.</li>
       </ul>
       <p>Add a number for strength: <code>[shake=2.5]</code>. Effects work in lines, thoughts and
       choices. The <b>Motion</b> buttons wrap whatever you've selected.</p>`,
      ex(`
SHERIFF: [shake]Get out of my town.[/shake]
SHERIFF: [wave]Easy now...[/wave]
SHERIFF: [wobble=1.5]I've had a few.[/wobble]
SHERIFF: [jump]Ha! Ha![/jump]
SHERIFF: Then [impact=3]DRAW[/impact].`)
    ]},

    { group: "Text", title: "Pacing the text", body: [
      `<p>Text types itself out. Two tags change its rhythm:</p>
       <ul>
         <li><code>[pause=0.6]</code> stops typing there for that many seconds. It has no closing
             tag.</li>
         <li><code>[speed=0.5]</code>…<code>[/speed]</code> types slower. Above 1 is faster.</li>
       </ul>
       <p>The <b>pause</b> button has ready-made lengths. You can save a set per character: name the
       set after the speaker, and it's picked when your cursor is on their line.</p>`,
      ex(`
SHERIFF: Ten paces.[pause=0.6] Then we turn.
SHERIFF: [speed=0.4]Real... slow...[/speed] Like that.`)
    ]},

    { group: "Text", title: "Colour and style", body: [
      `<p>Colour, bold and italic use angle brackets:</p>
       <ul>
         <li><code>&lt;color=#c81e1e&gt;</code>…<code>&lt;/color&gt;</code> colours the words.</li>
         <li><code>&lt;b&gt;</code>…<code>&lt;/b&gt;</code> is bold, and
             <code>&lt;i&gt;</code>…<code>&lt;/i&gt;</code> is italic.</li>
       </ul>
       <p>The <b>Colour</b> tab picks a colour and tells you whether it's readable in the game. To
       show a real square bracket, write <code>\\[</code>.</p>`,
      ex(`
SHERIFF: You picked the <color=#c81e1e>wrong town</color>.
SHERIFF: I said <b>now</b>, <i>stranger</i>.
SHERIFF: Room \\[3] is yours.`)
    ]},

    { group: "Text", title: "Notes to yourself", body: [
      `<p>A line starting with <code>//</code> is a note. The game ignores it. It has to be the whole
       line; <code>//</code> in the middle of dialogue is just part of what's said.</p>`,
      ex(`
// The Sheriff sounds tired here, not angry.
SHERIFF: Go home, kid.`)
    ]},

    // ---------------------------------------------------------------- finishing
    { group: "Finishing", title: "Fixing problems", body: [
      `<p>The <b>Checks</b> tab lists anything that looks wrong. Click one to jump to its line. Red
       means something is broken or will be left out of the game. Amber means it's probably a
       mistake. Line numbers in the margin turn the same colours.</p>
       <p>The usual mistakes, and what Checks says about them:</p>`,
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

    { group: "Finishing", title: "Into the game", body: [
      `<ol>
         <li>Type a name in the <b>File</b> box at the top. The game finds conversations by that name,
             so agree on it with whoever sets up the scene.</li>
         <li>Press <b>Download .txt</b>.</li>
         <li>Put the file in the game project at <code>Assets/Resources/Dialogue/</code>.</li>
         <li>In Unity, run <b>TenPaces &gt; Validate Dialogue</b>. It runs these same checks, plus a
             few only the game can do, such as upgrade names.</li>
       </ol>
       <p>Your work saves in this browser as you type, and nowhere else. Download a copy to keep it
       safe. The Cast list stays here too; the game's own list lives in Unity.</p>`
    ]}
  ];

  return { GUIDE };
});
