# AnatomeX: Premium UI/UX Redesign (Master Prompt)

You are a senior product designer and front-end engineer. Redesign the existing AnatomeX project to a premium level. Keep the 3D viewer, data and backend features working. This is a full redesign, not a color change.

## 0. Rules
1. Read the whole project first. Work on a new Git branch `redesign`.
2. Only Three.js as third-party code. No CDN, no frameworks. HTML, CSS, vanilla JS, PHP, MySQL.
3. Simple English. No emojis. Must work offline, on XAMPP and on cPanel.
4. Never mark anything DONE without testing it.

## 1. Design idea
5. "A quiet science museum": the 3D model is the exhibit, the interface stays out of the way.
6. One main action per screen. A 10 year old must understand it without help.
7. Avoid the generic AI look: purple or blue gradients, glow, glass, many identical cards, box inside box, tiny grey text, uppercase headings everywhere.

## 2. Design system (put all values in `tokens.css`)
8. Light: background #F7F5F0, surface #FFFFFF, text #17211E, secondary text #55625E, line #E3DED4, accent #B4462B, accent pressed #933620.
9. 3D stage (dark): #101416 with a soft studio floor shadow. Text on it #F2EFE8.
10. Success #2F6B45, warning #8A5A00, error #A32020. One muted color per body system, always shown with its name.
11. Optional dark mode with its own tested colors. All text contrast at least 4.5:1.
12. Fonts, stored locally: Source Serif 4 for headings, Atkinson Hyperlegible for everything else.
13. Type sizes: 14, 16, 18, 22, 28, 40 px. Body text 16 px. Nothing below 14 px.
14. Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64. Radius: 8 for controls, 16 for panels and sheets. Two shadows only.
15. One SVG icon set, same stroke width. Every important icon has a word beside or below it.
16. Build each component once, with default, hover, pressed, focus, selected, disabled and loading states: button, switch, search, tabs, panel, bottom sheet, dialog, toast, tooltip, slider, list row.

## 3. Home screen
17. Simple top bar: logo, Saved, Sign in.
18. A short headline, one large search box, and three large choices with real renders of the models: Human Body, Mitochondrion, Plastid.
19. Below: "Continue where you stopped" (only if it exists) and "Take a quiz".
20. Footer: Credits and "For education only, not medical advice". No fake numbers or reviews.
21. All models come from `models.json`, so new biology models can be added without new UI code.

## 4. Viewer screen
22. The model fills the screen and is centered in the free space, never hidden behind a panel.
23. Top: Back, model name, Search.
24. PC: one slim left panel "Show or hide" with large rows and switches. It can collapse.
25. PC: bottom tool bar with icon and word: Reset, Show names, Cut view, Pull apart, Guided tour, Quiz.
26. The info panel opens only after a tap on a part: name, what it does, where it is, nearby parts, Save, Note, Close.
27. Body depth is one slider with four clear stops: Skin, Muscles, Organs, Bones.
28. Active modes show a clear "Exit" button (Cut view, Pull apart, Tour, Quiz).

## 5. Phone
29. Bottom bar with four items, icon and word: Layers, Tools, Search, Quiz.
30. Bottom sheets with three heights (peek, half, full). Drag to resize; close by swipe down, X or tap outside.
31. The model moves up when a sheet opens so the selected part stays visible.
32. Touch targets at least 48 px. Respect safe areas and the on-screen keyboard. No sideways scroll.
33. Dropdowns and menus open inside the screen. On phone use sheets instead of dropdowns.

## 6. Easy to use
34. First visit: three short hints (drag to turn, pinch or scroll to zoom, tap a part). Skippable, shown once.
35. A Help button replays the hints.
36. Search shows results while typing, with the system name. Selecting one flies to the part.
37. Plain words only: Cut view, Pull apart, See through, Show only this.
38. Every action can be undone or reset. Empty and error states say what to do next.
39. Visitors never see FPS, part counts, Admin, setup links or database errors.

## 7. Motion
40. Timing: press 100 ms, hover 150 ms, panel 250 ms, sheet 300 ms, screen change 350 ms, camera flight 800 ms.
41. Ease out when things enter, ease in when they leave. Animate only transform and opacity.
42. Home choices turn slightly on hover. Lists appear with a short stagger.
43. The selected part highlights softly; other parts fade.
44. User input always interrupts animation. With `prefers-reduced-motion`, use simple fades.

## 8. Loading
45. First load: a body or cell outline that draws itself, with "Preparing the model" and a slim progress line. No MB or file names.
46. Show a light model first, then replace it with the detailed one without a jump.
47. Skeleton placeholders only for text panels and lists; small spinner inside buttons.
48. After 15 seconds or on failure: a friendly message and a Retry button.

## 9. Labels
49. Labels must not jump when the model turns: change side only after the point is well past the center, and move smoothly.
50. Hide labels for parts facing away. At most 8 on PC and 4 on phone. Never cover panels.

## 10. New models
51. Mitochondrion: outer membrane, inner membrane, cristae, matrix, intermembrane space, DNA, ribosomes, ATP synthase, cut-open view.
52. Plastid (chloroplast): outer and inner membranes, stroma, thylakoids, grana, lamellae, DNA, ribosomes, starch grain.
53. Use a licensed model with credit, or build with a Blender script using organic shapes. Label "Illustrative model, not to scale". Descriptions are short, sourced and marked "Needs review".

## 11. Safety fixes
54. `setup.php` must refuse to run when an admin exists. Remove all default passwords.
55. Never mark text "verified" automatically. Set existing entries to "needs_review".
56. Limit repeated login tries. Require login to save quiz results.

## 12. Order and approval
57. Step 1: design system page showing all components. Step 2: Home and Viewer for PC and phone. Send screenshots and WAIT for my approval.
58. Step 3: all other screens (search, info, quiz, tour, saved, sign in, admin, credits, errors). Step 4: new models and safety fixes.

## 13. Final test
59. Test at 360x740, 390x844, 768x1024, 1366x768 and 1920x1080, plus phone landscape. Open every menu, sheet and mode.
60. Check: keyboard only use, contrast, offline, no console errors, smooth on a mid-range phone.
61. Critique your own screenshots like a strict designer, fix the weak points, and repeat at least twice.
62. Reply with items 1 to 61, each DONE, PARTIAL or FAILED, with proof.