# LC100 interface system

Judge Dean LLC owns the game's visual language. Controls should feel like one restrained expedition instrument panel, and leave the vehicle and terrain visible. Shared tokens and control styling live in `ui-system.css`; HUD positioning stays in the existing layout stylesheets.

## Icons and labels

- Never use emoji, Unicode pictograms, operating-system icons, icon fonts, or unstyled native disclosure markers in the game UI. Rendering must be consistent across browsers and devices.
- Prefer a clear text label. **Skip intro** is text only. Continue, Back, Boards, radio power, and route selection use language rather than a decorative arrow or checkmark.
- Use the authored `ui-icons.svg` sprite for compact controls that benefit from a symbol: close, station stepping, navigation, map expansion, and steering cues. Extend that same family when another symbol is necessary.
- Draw icons on a 24 by 24 viewBox, using a 1.75-unit rounded stroke, `currentColor`, and no fill. Normal visible size is 22 px; compact navigation cues can use 20 px.
- Decorative SVGs have `aria-hidden="true"`, `focusable="false"`, and no pointer events. The parent button owns its accessible name and entire click target. Icon-only buttons require a specific label such as “Close radio.”
- Disclosure chevrons are authored CSS strokes matching the SVG family. Form sliders use explicitly styled tracks and thumbs on WebKit and Firefox; they must not inherit platform styling.

## Color and action hierarchy

| Role | Token | Value |
| --- | --- | --- |
| Base surface | `--ui-surface` | `#172d32` |
| Raised surface | `--ui-surface-raised` | `#203c41` |
| Primary text | `--ui-text` | `#fff2dc` |
| Supporting text | `--ui-text-muted` | `#c4d3ce` |
| Primary action | `--ui-accent` | `#f2a45f` |
| Primary action text | `--ui-ink` | `#142b30` |
| Active drivetrain state | `--ui-selection` | `#f0c39a` |
| Selected choice outline | `--ui-border-strong` | `#c4e2dc` |
| Keyboard focus | `--ui-focus` | `#ffd2a4` |

Orange means commit or advance: Continue, Keep exploring, and Pitch shelter. A chosen route has a pale outline, a quieter teal fill, and the word **Selected**. It is visually distinct from the orange confirmation button. Other toggles communicate their state through text or `aria-pressed`, a brighter outline, and a teal fill. Active drivetrain modes use sand fill with dark text for fast reading against the landscape.

Secondary actions use a dark teal surface and a pale border. The same hierarchy applies to the intro, route selection, radio, weather, recovery, and camp. Do not invent a new color or corner shape for an isolated control.

## Geometry and interaction

- Spacing scale: 4, 8, 12, 16, and 24 px.
- Corner radii: 8 px controls, 12 px cards, 16 px panels. The circular minimap and driving joystick are purpose-built instruments and retain their geometry.
- Minimum control target: 44 by 44 px for icon buttons; text controls are at least 44 px tall. Keep their responsive layout and safe-area spacing intact.
- Focus: a visible 2 px sand outline with 3 px offset. The minimap places focus inside its circular boundary to avoid clipping.
- Keep the existing sans-serif and monospaced text roles. Icons never depend on fonts.
- Color transitions last 140 ms. Panel entrances last 240 ms and use only composited opacity/translation. Respect reduced motion, keep controls immediately usable, and do not animate text metrics, panel dimensions, or driving HUD positions on key presses.
- Preserve semantic `button`, `dialog`, `details`, and range controls. Custom appearance must not replace keyboard interaction or accessible names.

## Driving instruments

Keep the next waypoint at upper left and the north-up compass at upper right. The entire compass opens the expedition map. Reserve the center for the truck and the road. On touch screens, keep the steering and brake targets clear of both the camera button and the 4x4 controls in either orientation.

The dial shows speed and automatic gear. Its orange arc tracks engine speed up to 6,000 RPM. In the wheel diagram, solid tires carry weight, outlines show unloaded wheels, and orange marks slip. Pair the diagram with the live Grip, Slip, Lift or Air label so color is never the only cue.

The **4x4** button exposes range, center lock and traction boards without pausing. A trail suggestion can open the same controls automatically. Keep them available for five seconds after the need passes. Respect a manual dismissal until the trail clears and keep a manually opened tray available until the driver closes it.

## Photo mode

The live crop and the saved photo use the same framing. Keep the thirds grid, controls, and crop mask out of exported photos. Hiding the controls preserves the camera angle, zoom and aspect ratio. Recalculate the frame after a screen rotation.

## Driving messages and camera stability

Messages must never reframe the world. The empty `#driving-view-window` element defines the mobile camera's stable clearance in `portrait-hud.css`. Reserve space for advice and status notices before they appear; observe only that box and the game viewport. Do not derive camera zoom or offsets from live text, transient visibility, or animated card bounds. Orientation and viewport changes still update the clearance.

Keep speed and driving controls anchored while advice opens, compacts, expands or closes. Phone advice stays compact below the navigation area while the minimap remains visible. Tapping the advice title opens the full explanation in a paused reading dialog; closing it resumes only when that dialog owned the pause. Camera clearance stays fixed across both states; board and water notices occupy reserved space outside the control flow. Bound long messages to their assigned area, preserve keyboard/touch scrolling, and use the shared focus outline. New copy starts at the top; unchanged copy and live water-depth readings preserve the reader's position. Keep the existing 30–45 second reading window. WASD resumes driving from a message; scrolling keys read a focused message instead of orbiting the camera.

The markup, portrait stylesheet, usability stylesheet and game bundle form one framing contract; update their cache versions together.

## Change checklist

Use the shared tokens and icon source; label the action plainly; verify hover, focus, pressed, disabled, and reduced-motion states. Check phone portrait, tablet landscape, and desktop for overlap, clipped targets, missing icons, and vehicle visibility before publishing. A decorative child must never intercept a button click.

## Trail markers

World checkpoints use the same orange, dark teal and cream palette as the interface. The next stop has an orange numbered fabric banner marked **Next**. Upcoming stops use weathered cream; passed stops use quiet teal with **Passed** and the authored check path while retaining their number. Numbers stay the same physical size when progress changes.

Use planted timber posts, dark metal hardware, stitched cloth and small named plaques. The large banner and name sit outside the left shoulder; a smaller opposite marker makes the passage clear. Signs read correctly from both sides, receive scene lighting and use subtle motion only on loose cloth. Reduced motion keeps the cloth still. Avoid floating number panels, glowing road lines, pulsing markers or default icon glyphs. Camp entrance signs stand outside the tent clearing and remain after arrival.

Prepare all route names and state labels in one atlas before driving. Reuse the four marker groups through checkpoint advances and origin shifts. Visual shoulder spacing is separate from the unchanged checkpoint acceptance radius; preserve the narrow bridge's clearance. Cache terrain-aware shoulder placement during startup so plaques stay above slopes without adding terrain probes to checkpoint transitions.

## Driving preferences and utility panels

Menu, radio, weather, settings, and full advice pause vehicle simulation while the soundtrack continues. Opening another utility transfers pause ownership; closing the last one resumes only if driving was active before it opened. Explicit pause, window blur, and route dialogs retain their own pause state.

Mobile players may choose the original joystick or separate steering and pedals in Settings. Both fit within the same stable control footprint and keep 44 px targets. Auto, Smooth, and Detailed graphics adjust rendering resolution only; vehicle physics, terrain contacts, and HUD geometry remain identical. Route cards show an authored path preview, Scenic or Technical character, and measured distance/stops, with a separate orange confirmation action.
